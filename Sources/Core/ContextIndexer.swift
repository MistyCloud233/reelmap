import Foundation

extension Home {
    var supplementary:URL { models.appendingPathComponent("Context",isDirectory:true) }
    var hasContext:Bool {FileManager.default.fileExists(atPath:supplementary.appendingPathComponent("Vision.mlmodelc").path)}
}

// The second pass uses the same thumbnails that the user sees. It does not
// open any additional originals. Deleting an asset also clears its vectors.
actor ContextIndexer {
    nonisolated static let width = 768
    private let encoder:VisionEncoder
    private let db:Cache
    init(home:Home) throws {
        db = try Cache(home.catalog)
        encoder = try VisionEncoder(models:home.supplementary,size:256,dimension:Self.width)
    }
    nonisolated static func pending(_ records:[String:RecordHeader],in db:Cache) throws -> [RecordHeader] {
        let have = try db.enhanced()
        return records.values.filter { have[$0.asset.id] != $0.times.count }.sorted {
            if $0.times.count != $1.times.count {return $0.times.count < $1.times.count}
            return $0.asset.added > $1.asset.added
        }
    }

    private func process(_ record:RecordHeader) throws {
        var data = [Float16]()
        data.reserveCapacity(Self.width*record.times.count)
        for i in record.times.indices {
            try Task.checkCancellation()
            try autoreleasepool {
                guard let jpeg = try db.thumbnail(record.asset.id,i),let cg = Pixels.image(data:jpeg) else {
                    throw ProgramError("无法载入已有缩略图")
                }
                let vector = try encoder.vector(cg)
                for sample in vector { data.append(Float16(sample)) }
            }
        }
        try Task.checkCancellation()
        try db.storeContext(data.withUnsafeBytes { Data($0) },for:record)
    }
    func run(_ work:[RecordHeader], progress:@escaping (Int,Int,Int)->Void) -> [Issue] {
        var errors = [Issue]()
        var frames = 0
        for (i,record) in work.enumerated() {
            if Task.isCancelled {break}
            do {try process(record)}
            catch is CancellationError {break}
            catch {errors.append(Issue(record.asset.title,"补充索引失败，仍可按画面查找",record.asset.path))}
            frames += record.times.count
            progress(i+1,frames,errors.count)
        }
        return errors
    }
}
