import Foundation
import SQLite3

struct IndexedShot {
    var time: Double
    let vector: [Float]
    let preview: Data
}

struct RecordHeader {
    var asset: Media
    var times: [Double]

    func nearest(_ t: Double) -> Int {
        guard times.count > 1 else { return 0 }
        var lo = 0, hi = times.count - 1
        while lo < hi {
            let center = (lo + hi) / 2
            if times[center] < t { lo = center + 1 } else { hi = center }
        }
        if lo > 0 && t - times[lo-1] < times[lo] - t { return lo - 1 }
        return lo
    }
}

// Use a separate read connection for thumbnails so scrolling never waits for
// feature decoding or the next video. A transaction commits an entire item.
private let copyValue = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
private final class Statement {
    let db: OpaquePointer
    let p: OpaquePointer
    init(_ db: OpaquePointer, _ sql: String) throws {
        self.db = db
        var ptr: OpaquePointer?
        guard sqlite3_prepare_v2(db,sql,-1,&ptr,nil) == SQLITE_OK, let ptr else {
            throw ProgramError(String(cString:sqlite3_errmsg(db)))
        }
        p = ptr
    }
    deinit { sqlite3_finalize(p) }
    func reset() { sqlite3_reset(p); sqlite3_clear_bindings(p) }
    func bind(_ i:Int32,_ value:String) { sqlite3_bind_text(p,i,value,-1,copyValue) }
    func bind(_ i:Int32,_ value:Int) { sqlite3_bind_int64(p,i,Int64(value)) }
    func bind(_ i:Int32,_ value:Data) throws {
        let code = value.withUnsafeBytes { sqlite3_bind_blob64(p, i, $0.baseAddress, UInt64($0.count), copyValue) }
        if code != SQLITE_OK { throw ProgramError(String(cString:sqlite3_errmsg(db))) }
    }
    func step() throws -> Bool {
        let result = sqlite3_step(p)
        if result == SQLITE_ROW { return true }
        guard result == SQLITE_DONE else { throw ProgramError(String(cString:sqlite3_errmsg(db))) }
        return false
    }
    func run() throws { _ = try step() }
    func text(_ i:Int32) -> String {
        guard let value = sqlite3_column_text(p,i) else { return "" }
        return String(cString:value)
    }
    func data(_ i:Int32) -> Data {
        guard let memory = sqlite3_column_blob(p,i) else { return Data() }
        return Data(bytes:memory,count:Int(sqlite3_column_bytes(p,i)))
    }
}

final class Cache {
    private let db: OpaquePointer
    init(_ url: URL, readOnly: Bool = false) throws {
        var pointer: OpaquePointer?
        let flags = (readOnly ? SQLITE_OPEN_READONLY : (SQLITE_OPEN_CREATE | SQLITE_OPEN_READWRITE)) | SQLITE_OPEN_FULLMUTEX
        let opened = sqlite3_open_v2(url.path,&pointer,flags,nil)
        guard opened == SQLITE_OK, let pointer else {
            if let pointer { sqlite3_close(pointer) }
            throw ProgramError("无法打开画面索引")
        }
        db = pointer
        sqlite3_busy_timeout(db,4000)
        try sql("PRAGMA cache_size=-8192; PRAGMA temp_store=MEMORY;")
        if !readOnly {
            try sql("""
                PRAGMA journal_mode=WAL;
                PRAGMA synchronous=NORMAL;
                PRAGMA foreign_keys=ON;
                PRAGMA journal_size_limit=8388608;
                CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, stamp TEXT NOT NULL, body BLOB NOT NULL, times BLOB NOT NULL);
                CREATE TABLE IF NOT EXISTS embeddings(id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE, vec BLOB NOT NULL);
                CREATE TABLE IF NOT EXISTS previews(id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
                    number INTEGER NOT NULL, jpeg BLOB NOT NULL, PRIMARY KEY(id,number));
                CREATE TABLE IF NOT EXISTS context1(id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
                    stamp TEXT NOT NULL, vec BLOB NOT NULL);
                PRAGMA user_version=1;
                """)
        }
    }
    deinit { sqlite3_close_v2(db) }

    private func sql(_ statement:String) throws {
        guard sqlite3_exec(db,statement,nil,nil,nil) == SQLITE_OK else { throw ProgramError(String(cString:sqlite3_errmsg(db))) }
    }

    private func transaction(_ body:() throws -> Void) throws {
        try sql("BEGIN IMMEDIATE")
        do { try body(); try sql("COMMIT") }
        catch { try? sql("ROLLBACK"); throw error }
    }

    func headers() throws -> [String:RecordHeader] {
        let stmt = try Statement(db,"SELECT id,body,times FROM assets ORDER BY rowid")
        let decoder = JSONDecoder()
        var all = [String:RecordHeader]()
        while try stmt.step() {
            let key = stmt.text(0)
            guard let item = try? decoder.decode(Media.self,from:stmt.data(1)), item.id == key,
                  let times = try? decoder.decode([Double].self,from:stmt.data(2)), !times.isEmpty,
                  times.allSatisfy({$0.isFinite && $0 >= 0}) else { continue }
            all[key] = RecordHeader(asset:item,times:times)
        }
        return all
    }

    func update(_ items: [Media], removing ids: [String]) throws {
        guard !items.isEmpty || !ids.isEmpty else { return }
        let remove = try Statement(db,"DELETE FROM assets WHERE id=?")
        let change = try Statement(db,"UPDATE assets SET body=? WHERE id=? AND stamp=?")
        let encoder = JSONEncoder()
        try transaction {
            for id in ids {
                remove.reset()
                remove.bind(1,id)
                try remove.run()
            }
            for item in items {
                change.reset()
                try change.bind(1,encoder.encode(item))
                change.bind(2,item.id)
                change.bind(3,item.stamp)
                try change.run()
            }
        }
    }

    func store(_ item:Media, shots:[IndexedShot]) throws {
        guard !shots.isEmpty, shots.allSatisfy({ $0.vector.count == Feature.full && !$0.preview.isEmpty }) else {
            throw ProgramError("没有可用的画面")
        }
        let encoder = JSONEncoder()
        let body = try encoder.encode(item)
        let times = try encoder.encode(shots.map(\.time))
        var values = [Float16]()
        values.reserveCapacity(Feature.full * shots.count)
        for shot in shots { for value in shot.vector { values.append(Float16(value)) } }
        let packed = values.withUnsafeBytes { Data($0) }
        try transaction {
            let remove = try Statement(db,"DELETE FROM assets WHERE id=?")
            remove.bind(1,item.id)
            try remove.run()
            let header = try Statement(db,"INSERT INTO assets(id,stamp,body,times) VALUES (?,?,?,?)")
            header.bind(1,item.id)
            header.bind(2,item.stamp)
            try header.bind(3,body)
            try header.bind(4,times)
            try header.run()
            let features = try Statement(db,"INSERT INTO embeddings(id,vec) VALUES (?,?)")
            features.bind(1,item.id)
            try features.bind(2,packed)
            try features.run()
            let preview = try Statement(db,"INSERT INTO previews(id,number,jpeg) VALUES (?,?,?)")
            for (i,shot) in shots.enumerated() {
                preview.reset()
                preview.bind(1,item.id)
                preview.bind(2,i)
                try preview.bind(3,shot.preview)
                try preview.run()
            }
        }
    }

    func thumbnail(_ id:String,_ index:Int) throws -> Data? {
        let stmt = try Statement(db,"SELECT jpeg FROM previews WHERE id=? AND number=?")
        stmt.bind(1,id)
        stmt.bind(2,index)
        return try stmt.step() ? stmt.data(0) : nil
    }

    func appendVectors(_ keys: [(String,String,Int)], into buffer: inout [Float]) throws {
        let stmt = try Statement(db,"SELECT vec FROM embeddings JOIN assets USING(id) WHERE id=? AND assets.stamp=?")
        for (key, stamp, count) in keys {
            stmt.reset()
            stmt.bind(1,key)
            stmt.bind(2,stamp)
            let n = count*Feature.full
            guard try stmt.step(), sqlite3_column_bytes(stmt.p,0) == n*2, let p = sqlite3_column_blob(stmt.p,0) else {
                throw ProgramError("画面特征不完整，请在素材来源中重新建立索引")
            }
            // SQLite doesn't promise Float16 alignment.
            let data = UnsafeRawBufferPointer(start:p,count:n*2)
            for i in 0..<n { buffer.append(Float(data.loadUnaligned(fromByteOffset:i*2,as:Float16.self))) }
        }
    }

    func enhanced() throws -> [String:Int] {
        let stmt = try Statement(db,"SELECT context1.id,length(vec) FROM context1 JOIN assets USING(id) WHERE assets.stamp=context1.stamp")
        var have = [String:Int]()
        while try stmt.step() {have[stmt.text(0)] = Int(sqlite3_column_int64(stmt.p,1))/(ContextIndexer.width*2)}
        return have
    }
    func storeContext(_ packed:Data, for r:RecordHeader) throws {
        guard packed.count == ContextIndexer.width*2*r.times.count else { throw ProgramError("特征维度不一致") }
        let stmt = try Statement(db,"INSERT OR REPLACE INTO context1(id,stamp,vec) SELECT id,stamp,? FROM assets WHERE id=? AND stamp=?")
        try stmt.bind(1,packed)
        stmt.bind(2,r.asset.id)
        stmt.bind(3,r.asset.stamp)
        try stmt.run()
    }
    func contextVectors(_ records:[RecordHeader]) throws -> (data:[Float],rows:[Int]) {
        let stmt = try Statement(db,"SELECT vec FROM context1 WHERE id=? AND stamp=?")
        var rows = [Int](), data = [Float](), row = 0
        let total = records.reduce(0){ $0 + $1.times.count }
        rows.reserveCapacity(total)
        data.reserveCapacity(total*ContextIndexer.width)
        for r in records {
            let n = r.times.count*ContextIndexer.width
            defer { row += r.times.count }
            stmt.reset()
            stmt.bind(1,r.asset.id)
            stmt.bind(2,r.asset.stamp)
            guard try stmt.step(), sqlite3_column_bytes(stmt.p,0) == n*2,let p = sqlite3_column_blob(stmt.p,0) else {continue}
            rows.append(contentsOf:row..<(row+r.times.count))
            let bytes = UnsafeRawBufferPointer(start:p,count:n*2)
            for i in 0..<n { data.append(Float(bytes.loadUnaligned(fromByteOffset:i*2,as:Float16.self))) }
        }
        return (data,rows)
    }

    func check() throws -> String {
        let stmt = try Statement(db,"PRAGMA quick_check")
        return try stmt.step() ? stmt.text(0) : ""
    }
    func counts() throws -> (Int,Int,Int) {
        let stmt = try Statement(db,"SELECT (SELECT count(*) FROM assets),(SELECT count(*) FROM previews),(SELECT count(*) FROM embeddings)")
        guard try stmt.step() else { return (0,0,0) }
        return (0...2).map { Int(sqlite3_column_int64(stmt.p,Int32($0))) }.triple
    }
}

private extension Array where Element == Int {
    var triple: (Int,Int,Int) { (self[0],self[1],self[2]) }
}
