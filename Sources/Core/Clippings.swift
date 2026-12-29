import Foundation
import CoreGraphics
import AVFoundation
import Accelerate

struct Clipping: Codable, Hashable, Identifiable {
    var id = UUID()
    let point: Point
    let title: String
    let author: String
    let source: String
    let video: Bool
    var note: String = ""
    var moments: [Double]?
    init(media:Media, point:Point, note:String = "", moments:[Double]? = nil) {
        self.point = point
        title = media.title
        author = media.author
        source = media.link
        video = media.video
        self.note = note
        self.moments = moments
    }

    private func markdown(_ value:String) -> String {
        value.replacingOccurrences(of:"\\",with:"\\\\")
            .replacingOccurrences(of:"[",with:"\\[").replacingOccurrences(of:"]",with:"\\]")
            .replacingOccurrences(of:"<",with:"&lt;").replacingOccurrences(of:">",with:"&gt;")
    }

    var attribution: String {
        let label = markdown(title)
        let safe = Media.creditLink(source)
        var text = safe.isEmpty ? label : "[\(label)](<\(safe)>)"
        if !author.isEmpty { text += "（\(markdown(author))）" }
        if let link = point.eagleLink {
            let page = point.assetID.split(separator:"~").last.flatMap { Int($0) }
            let locator = video ? point.label : point.assetID.contains("~") && page != nil ? "第 "+String(page!)+" 页" : "在 Eagle 中查看"
            text += "  [\(locator)](\(link.absoluteString))"
        }
        if video, let moments, moments.count > 1 {
            text += "\n\n分镜时间码  " + moments.map { $0.clock(3) }.joined(separator:"   ")
        }
        if !note.trimmed.isEmpty { text += "\n\n" + markdown(note.trimmed) }
        return text
    }
}

struct Board: Codable, Hashable, Identifiable {
    var id = UUID()
    var title: String
    var items = [Clipping]()

    mutating func add(_ value:Clipping) {
        if let i = items.firstIndex(where: { $0.point.corresponds(value.point) }) {
            if let times = value.moments { items[i].moments = times }
            if !value.note.isEmpty { items[i].note = value.note }
        } else { items.append(value) }
    }
    var markdown: String {
        "# " + title + "\n\n" + items.map(\.attribution).joined(separator:"\n\n") + "\n"
    }
}

struct BoardBook: Codable, Hashable {
    var version = 1
    var boards: [Board]
    var current: UUID
    init(_ board:Board = Board(title:"已选画面")) {
        boards = [board]
        current = board.id
    }
    var index: Int { boards.firstIndex { $0.id == current } ?? 0 }
    var active: Board {
        get { boards[index] }
        set { boards[index] = newValue }
    }
    func verify() throws {
        guard version == 1, !boards.isEmpty, boards.contains(where: {$0.id == current}),
              Set(boards.map(\.id)).count == boards.count,
              boards.allSatisfy({ !$0.title.trimmed.isEmpty && Set($0.items.map(\.id)).count == $0.items.count }) else {
            throw ProgramError("无法读取以前保存的画面，原文件已保留")
        }
    }
    static func load(_ home:Home) throws -> BoardBook {
        if !FileManager.default.fileExists(atPath:home.collection.path) { return BoardBook() }
        let book = try JSONDecoder().decode(BoardBook.self,from:Data(contentsOf:home.collection))
        try book.verify()
        return book
    }
    func save(_ home:Home) throws {
        try verify()
        if FileManager.default.fileExists(atPath:home.collection.path) {
            let old = try Data(contentsOf:home.collection)
            let previous = try JSONDecoder().decode(BoardBook.self,from:old)
            try previous.verify()
            if self == previous { return }
            try old.write(to:home.root.appendingPathComponent("Boards.previous.json"),options:.atomic)
        }
        try home.save(self,at:home.collection)
    }
}

enum Division: String, Codable, CaseIterable {
    case change = "按变化"
    case even = "等间隔"
}

struct Slice: Identifiable {
    let id = UUID()
    let time: Double
    let image: CGImage
    var edited = false
}

enum SequenceMaker {
    // Use frame differences as a measure of visible change, blended with
    // elapsed time. The first and last available exposures stay in the strip.
    static func positions(_ times:[Double], descriptors:[[Float]], amount:Int, mode:Division) -> [Int] {
        guard times.count > amount, amount >= 2 else { return Array(times.indices) }
        let n = times.count
        let span = max(0.0001,times[n-1]-times[0])
        var differences = [Float](repeating:0,count:n)
        if mode == .change && descriptors.count == n {
            for i in 1..<n {
                let a = descriptors[i-1], b = descriptors[i]
                guard a.count == b.count, !a.isEmpty else { continue }
                let motion = vDSP.distanceSquared(a,b)
                differences[i] = min(1.45,max(0,sqrt(motion)-0.035))
            }
        }
        let total = Double(vDSP.sum(differences))
        let weight = mode == .change && total > 0.01 ? 0.75 : 0.0
        var cumulative = [Double](repeating:0,count:n)
        var soFar: Double = 0
        for i in 1..<n {
            soFar += Double(differences[i])
            cumulative[i] = weight * soFar/max(0.01,total) + (1-weight)*(times[i]-times[0])/span
        }
        var output = [0]
        for i in 1..<(amount-1) {
            let target = Double(i)/Double(amount-1)
            let start = output[i-1]+1
            let limit = n-(amount-i)
            var best = start
            if start < limit {
                for j in (start+1)...limit {
                    if abs(cumulative[j]-target) < abs(cumulative[best]-target) { best = j }
                    if cumulative[j] > target { break }
                }
            }
            output.append(best)
        }
        output.append(n-1)
        return output
    }

    static func make(_ media: Media, start:Double, end:Double, count:Int, mode:Division,
                     fixed:[Double]? = nil) async throws -> [Slice] {
        guard media.video, start < end, media.available() else { throw ProgramError("请先选一段可以播放的原片") }
        let gen = Frames.generator(media,maxSide:480)
        let amount = max(2,min(16,count))
        var samples = [RawFrame]()
        let frames = fixed?.count ?? max(amount,min(64,Int(ceil((end-start)*min(24,1/media.frameStep)))+1))
        let probes = fixed ?? (0..<frames).map { start + (end-start)*Double($0)/Double(frames-1) }
        guard probes.count >= 2, probes.count <= 80 else { throw ProgramError("这组分镜的帧数无效") }
        for await result in gen.images(for:probes.map { Frames.exposure($0,media) }) {
            try Task.checkCancellation()
            if case let .success(_,image,actual) = result, actual.seconds.isFinite {
                samples.append(RawFrame(image:image,time:max(0,actual.seconds)))
            }
        }
        samples.sort { $0.time < $1.time }
        var unique = [RawFrame]()
        for r in samples where r.time > (unique.last?.time ?? -1)+0.0004 { unique.append(r) }
        // Low frame-rate slide shows and edit lists occasionally reject batched requests.
        if unique.count < (fixed?.count ?? amount) {
            for t in fixed ?? (0..<amount).map({ start+(end-start)*Double($0)/Double(amount-1) }) {
                try Task.checkCancellation()
                if let frame = try? await Frames.extract(gen,item:media,at:t),
                   !unique.contains(where:{abs($0.time-frame.time)<0.0004}) { unique.append(frame) }
            }
            unique.sort { $0.time < $1.time }
        }
        guard unique.count >= 2 else { throw ProgramError("这一段只有一帧可读，请放宽选区") }
        if let fixed {
            guard unique.count == fixed.count,zip(unique,fixed).allSatisfy({abs($0.time-$1)<0.001}) else {
                throw ProgramError("有几帧无法从原片中恢复，已保留原记录")
            }
        }
        let indices = positions(unique.map(\.time),descriptors:mode == .change ? unique.map{Feature.appearance($0.image)} : [],
                                amount:fixed?.count ?? amount,mode:mode)
        return indices.map { Slice(time:unique[$0].time,image:unique[$0].image) }
    }
}

struct SheetCell {
    let image: CGImage
    var time: String
    var caption: String = ""
    var note: String = ""
}
struct ContactSheet {
    let title: String
    let author: String
    let period: String
    let cells: [SheetCell]
    let mixed: Bool
}

enum SheetSource {
    static func motion(_ media: Media, points: [Double]) async throws -> ContactSheet {
        guard let start = points.first, let end = points.last, end > start, media.available() else { throw ProgramError("无法读取分镜原件") }
        let gen = Frames.generator(media,maxSide:1350)
        var cells = [SheetCell]()
        for t in points {
            try Task.checkCancellation()
            let frame = try await Frames.extract(gen,item:media,at:t)
            guard abs(frame.time-t) < max(0.0009,media.frameStep*0.55) else { throw ProgramError("有一帧的时间已改变，请重新拆分") }
            cells.append(SheetCell(image:frame.image,time:frame.time.clock(3)))
        }
        return ContactSheet(title:media.title,author:media.author,period:start.clock(2)+" — "+end.clock(2),cells:cells,mixed:false)
    }
    static func board(_ board: Board, library:FilmLibrary) async throws -> ContactSheet {
        guard !board.items.isEmpty else { throw ProgramError("请先选择画面") }
        guard board.items.count <= 48 else { throw ProgramError("一张总览图最多容纳 48 项。导出文件夹可以保留全部素材。") }
        var cells = [SheetCell]()
        for entry in board.items {
            try Task.checkCancellation()
            guard let hit = library.hit(entry.point) else { throw ProgramError("找不到「\(entry.title)」的原件") }
            let frame = try await Frames.read(hit.media,at:entry.point.time,maxSide:950)
            let caption = entry.author.isEmpty ? entry.title : entry.title + "（" + entry.author + "）"
            cells.append(SheetCell(image:frame.image,time:entry.video ? entry.point.label : "",caption:caption,note:entry.note))
        }
        return ContactSheet(title:board.title,author:"",period:"\(cells.count) 张参考",cells:cells,mixed:true)
    }
}
