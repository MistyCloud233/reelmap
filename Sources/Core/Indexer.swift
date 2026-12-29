import Foundation
import AVFoundation
import CoreGraphics
import Accelerate

struct ScanPlan {
    let cached: [String:RecordHeader]
    let pending: [Media]
    let failures: [Issue]
    let ignored: Int
    let locked: Int

    static func make(_ inventory: Inventory, cache: Cache, keepUnavailable:Bool = true,
                     known:[String:RecordHeader]? = nil,readOnly:Bool = false) throws -> ScanPlan {
        let old = try known ?? cache.headers()
        var existing = [String:RecordHeader]()
        var update = [Media](), jobs = [Media]()
        for var item in inventory.media {
            if let record = old[item.id], record.asset.stamp == item.stamp, record.asset.root == item.root,
               item.video == record.asset.video,record.asset.playbackAvailable {
                item.playbackPath = record.asset.playbackPath
                item.width = record.asset.width
                item.height = record.asset.height
                item.duration = record.asset.duration
                item.fps = record.asset.fps
                if item != record.asset { update.append(item) }
                existing[item.id] = RecordHeader(asset:item,times:record.times)
            } else {
                jobs.append(item)
            }
        }
        let valid = Set(inventory.media.map(\.id))
        let obsolete = old.compactMap { key, value in
            valid.contains(key) || (keepUnavailable && inventory.unavailable.contains(value.asset.root)) ? nil : key
        }
        if !readOnly {try cache.update(update, removing:obsolete)}
        return ScanPlan(cached:existing, pending:jobs, failures:inventory.issues, ignored:inventory.ignored, locked:inventory.locked)
    }
}

struct ScanProgress {
    let total: Int
    let completed: Int
    let indexed: Int
    let frames: Int
    let name: String
    let failure: Issue?
}

struct ScanReport {
    let cached: [String:RecordHeader]
    let failures: [Issue]
    let skipped: Int
    let canceled: Bool
}

struct RawFrame {
    let image: CGImage
    let time: Double
}

enum Frames {
    static func generator(_ item: Media, maxSide:Int = 0) -> AVAssetImageGenerator {
        let gen = AVAssetImageGenerator(asset:AVURLAsset(url:item.playbackFile))
        gen.appliesPreferredTrackTransform = true
        gen.requestedTimeToleranceBefore = .zero
        gen.requestedTimeToleranceAfter = .zero
        if maxSide > 0 { gen.maximumSize = CGSize(width:maxSide,height:maxSide) }
        return gen
    }

    // A presentation timestamp can round down by one tick when converted to the
    // asset time base. Step a few microseconds into this exposure, not a whole frame.
    static func exposure(_ seconds:Double, _ item:Media) -> CMTime {
        item.limit(seconds + 0.00001).cmTime
    }
    static func read(_ item: Media, at seconds: Double, maxSide:Int = 0) async throws -> RawFrame {
        guard item.available() else { throw ProgramError("原件已移动或替换，请更新素材库") }
        if !item.video {
            let side = maxSide > 0 ? maxSide : max(item.width,item.height,4096)
            guard let image = Paper.bitmap(item,side:min(side,32768)) else { throw ProgramError("无法打开原图") }
            return RawFrame(image:image,time:0)
        }
        let gen = generator(item,maxSide:maxSide)
        return try await extract(gen, item:item, at:seconds)
    }

    static func extract(_ gen: AVAssetImageGenerator, item:Media, at seconds:Double) async throws -> RawFrame {
        let t = item.limit(seconds)
        try Task.checkCancellation()
        let request = exposure(t,item)
        do {
            let (image, actual) = try await gen.image(at:request)
            return RawFrame(image:image,time:actual.seconds.isFinite ? max(0,actual.seconds) : t)
        } catch {
            try Task.checkCancellation()
            // Some files have an empty edit at the beginning or end.
            let safe = min(max(item.frameStep*0.6, t+0.0005), max(0,item.duration-item.frameStep))
            let (image, actual) = try await gen.image(at:safe.cmTime)
            return RawFrame(image:image,time:actual.seconds.isFinite ? max(0,actual.seconds) : safe)
        }
    }

    static func probes(duration:Double, fps:Double) -> [CMTime] {
        guard duration > 0, duration.isFinite else { return [] }
        let step: Double
        switch duration {
        case ..<12: step = 0.28
        case ..<40: step = 0.52
        case ..<95: step = 0.8
        case ..<215: step = 1.1
        case ..<540: step = 1.55
        default: step = 2.1
        }
        let delta = max(step, fps >= 0.01 && fps < 5 ? 1/fps : 0)
        let count = max(1,min(900,Int(ceil(min(duration/delta,900)))))
        return (0..<count).map { ((Double($0)+0.42)*duration/Double(count)).cmTime }
    }
}

actor Indexer {
    private let home:Home
    private let encoder: VisionEncoder
    private let db: Cache
    private let start: [String:RecordHeader]

    init(home: Home, cached: [String:RecordHeader]) throws {
        self.home = home
        self.db = try Cache(home.catalog)
        self.encoder = try VisionEncoder(models:home.models)
        self.start = cached
    }

    private func shot(_ cg: CGImage, time:Double, previous:IndexedShot?, still:Bool) throws -> IndexedShot? {
        try autoreleasepool {
            guard time.isFinite, time >= 0 else { return nil }
            if let previous, time - previous.time < 0.008 { return nil }
            let appearance = Feature.appearance(cg)
            if let previous, time - previous.time < 3.6 {
                let before = previous.vector[Feature.semantic...]
                // Very similar adjacent exposures don't all need an embedding.
                let sq: Float = vDSP.distanceSquared(before,appearance)
                if sq < 0.0014 { return nil }
            }
            let vector = try encoder.vector(cg)
            if let previous, time - previous.time < 3.6,
               vDSP.dot(previous.vector.prefix(Feature.semantic),vector) > 0.9978 { return nil }
            return IndexedShot(time:time, vector:vector + appearance, preview:try Pixels.encode(cg,quality:still ? 0.81 : 0.67))
        }
    }

    private func still(_ item: Media) throws -> RecordHeader {
        var media = item
        guard let image = Paper.bitmap(media,side:560),
              let shot = try shot(image,time:0,previous:nil,still:true) else { throw ProgramError("图片无法解码") }
        if media.page == nil,let (width,height) = Pixels.dimensions(url:media.file) {
            media.width = width
            media.height = height
        } else {
            media.width = image.width
            media.height = image.height
        }
        media.duration = 0
        guard media.available() else { throw ProgramError("索引期间原件发生了变化") }
        try db.store(media,shots:[shot])
        return RecordHeader(asset:media,times:[0])
    }

    private func movie(_ item:Media) async throws -> RecordHeader {
        var media = try await Compatibility.playback(item,home:home)
        let asset = AVURLAsset(url:media.playbackFile)
        let d = try await asset.load(.duration).seconds
        guard d.isFinite, d > 0, let track = try await asset.loadTracks(withMediaType:.video).first else {
            throw ProgramError("找不到视频轨道")
        }
        let (size, transform, rate) = try await track.load(.naturalSize,.preferredTransform,.nominalFrameRate)
        let extent = CGRect(origin:.zero,size:size).applying(transform)
        media.width = Int(abs(extent.width).rounded())
        media.height = Int(abs(extent.height).rounded())
        media.duration = d
        media.fps = rate.isFinite ? Double(rate) : 0
        let gen = AVAssetImageGenerator(asset:asset)
        gen.appliesPreferredTrackTransform = true
        gen.maximumSize = CGSize(width:384,height:384)
        gen.requestedTimeToleranceBefore = .zero
        gen.requestedTimeToleranceAfter = .zero
        let requested = Frames.probes(duration:d,fps:media.fps)
        var shots = [IndexedShot]()
        for i in stride(from:0,to:requested.count,by:48) {
            try Task.checkCancellation()
            let batch = Array(requested[i..<min(i+48,requested.count)])
            var ready = [(Double,CGImage)]()
            for await result in gen.images(for:batch) {
                try Task.checkCancellation()
                if case let .success(_,image,actual) = result, actual.seconds.isFinite {
                    ready.append((max(0,actual.seconds),image))
                }
            }
            for (t,cg) in ready.sorted(by:{ $0.0 < $1.0 }) {
                try Task.checkCancellation()
                if let shot = try shot(cg,time:t,previous:shots.last,still:false) { shots.append(shot) }
                await Task.yield()
            }
        }
        if shots.isEmpty {
            let frame = try await Frames.extract(gen,item:media,at:d/2)
            if let first = try shot(frame.image,time:frame.time,previous:nil,still:false) { shots.append(first) }
        }
        guard media.available() else { throw ProgramError("索引期间原件发生了变化") }
        try db.store(media,shots:shots)
        return RecordHeader(asset:media,times:shots.map(\.time))
    }

    private func one(_ item: Media) async -> (RecordHeader?,Issue?) {
        do {
            try Task.checkCancellation()
            let record = item.video ? try await movie(item) : try still(item)
            return (record,nil)
        } catch is CancellationError { return (nil,nil) }
        catch {
            return (nil,Issue(item.title,(error as? ProgramError)?.message ?? "无法解码原件", item.path))
        }
    }

    func run(_ jobs: [Media], progress: @escaping (ScanProgress) -> Void) async -> ScanReport {
        var records = start
        var frames = start.values.reduce(0) { $0 + $1.times.count }
        var failures = [Issue]()
        let total = jobs.count
        var done = 0
        await withTaskGroup(of:(RecordHeader?,Issue?).self) { group in
            var next = 0
            func submit() {
                guard !Task.isCancelled, next < total else { return }
                let m = jobs[next]
                next += 1
                group.addTask { await self.one(m) }
            }
            submit()
            submit()
            while let (record, failure) = await group.next() {
                if let record { records[record.asset.id] = record; frames += record.times.count }
                if let failure { failures.append(failure) }
                if record != nil || failure != nil { done += 1 }
                progress(ScanProgress(total:total, completed:done, indexed:records.count,frames:frames,
                                      name:record?.asset.title ?? failure?.title ?? "",failure:failure))
                if Task.isCancelled { group.cancelAll() } else { submit() }
            }
        }
        return ScanReport(cached:records,failures:failures,skipped:max(0,total-done),canceled:Task.isCancelled)
    }
}
