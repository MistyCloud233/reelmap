import Foundation
import AppKit
import CoreGraphics
import ImageIO

struct Envelope: Decodable {
    var seq: Int
    var op: String
    var root:String?
    var query:String?
    var topics:[String]?
    var after:String?
    var mode:String?
    var scope:String?
    var aspect:String?
    var style:String?
    var gap:Double?
    var ids:[String]?
    var offset:Int?
    var key:String?
    var stamp:String?
    var time:Double?
    var end:Double?
    var thumbs:[Token]?
    var picture:String?
    var steps:Int?
    var sample:[Double]?
    var count:Int?
    var even:Bool?
    var note:String?
    var quality:String?
    var sort:String?
    var assist:Bool?
    var cue:DesignCue?
    var secondCue:DesignCue?
    var directory:String?
    var chosen:[Part]?
    var ratings:[String:Int]?
    var notes:[String:[EagleMarker]]?
    struct Part: Decodable {
        let key:String
        let stamp:String
        let time:Double
        var end:Double?
        var note:String?
        var moments:[Double]?
    }

    struct Token:Decodable {let key:String;let n:Int}
}

enum Wire {
    private static let lock = NSLock()
    static func write(_ object:[String:Any]) {
        var line = (try? JSONSerialization.data(withJSONObject:object,options:[.withoutEscapingSlashes])) ?? Data("{\"error\":\"无法序列化响应\"}".utf8)
        line.append(10)
        lock.lock()
        defer {lock.unlock()}
        do {try FileHandle.standardOutput.write(contentsOf:line)}
        catch {exit(0)}
    }
    static func answer(_ seq:Int,_ fields:[String:Any]) {
        var result = fields
        result["seq"] = seq
        write(result)
    }
}

@main struct Client {
    // The plugin has no HTTP listener. Input and output are private pipes held
    // only by the instance Eagle starts. Closing the pipe ends the process.
    static func main() async {
        signal(SIGPIPE,SIG_IGN)
        let args = CommandLine.arguments
        guard args.count >= 2,args[1] == "--eagle" else {return}
        let binary = URL(fileURLWithPath:args[0]).standardizedFileURL.resolvingSymlinksInPath()
        var home = Home(models:binary.deletingLastPathComponent().appendingPathComponent("Models",isDirectory:true))
        var trial = false
        #if QA
        if let models = ProcessInfo.processInfo.environment["REELMAP_TEST_MODELS"],
            let testPath = ProcessInfo.processInfo.environment["REELMAP_TEST_DIR"] {
            trial = true
            home = Home(root:URL(fileURLWithPath:testPath),models:URL(fileURLWithPath:models),readCatalog:Home().catalog)
        }
        #endif
        var service:Lens?
        let decoder = JSONDecoder()
        while let line = readLine() {
            guard line.utf8.count <= 24_000_000,let request = try? decoder.decode(Envelope.self,from:Data(line.utf8)) else {
                Wire.write(["seq":-1,"error":"无法读取请求，请缩小参考图再试"])
                continue
            }
            if request.op == "exit" {break}
            do {
                if service==nil,request.op=="begin",let root=request.root,root.hasPrefix("/"),root.lowercased().hasSuffix(".library") {
                    let path = URL(fileURLWithPath:root).standardizedFileURL.path
                    if !trial {
                        let prior = (try? home.sourcePaths()) ?? []
                        if prior.count != 1 || URL(fileURLWithPath:prior[0]).standardizedFileURL.path != path {
                            let location = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
                              .appendingPathComponent("Reelmap/Indexes/"+path.digest,isDirectory:true)
                            home = Home(root:location,models:home.models)
                            if !FileManager.default.fileExists(atPath:home.folders.path) {try home.save([path],at:home.folders)}
                        }
                    }
                    service=Lens(home,trial:trial)
                }
                guard let service else {throw ProgramError("请先打开 Eagle 资源库")}
                Wire.answer(request.seq,try await service.serve(request))
            }
            catch {
                let label = (error as? ProgramError)?.message ?? "这个操作没有完成，请刷新素材库后重试"
                Wire.answer(request.seq,["error":label])
            }
        }
        await service?.stop()
    }
}

actor Lens {
    typealias Info = [String:Any]
    let home:Home
    let trial:Bool
    var allowedRoot:String?
    var library = FilmLibrary.empty
    var current = [Hit]()
    var sourceProblems = [Issue]()
    var shelves = [Shelf]()
    var pending = 0
    var hitsVersion = UUID()
    var thumbnails:Cache?
    var reference:Reference?
    var engine:SearchEngine
    var hasArchive=false
    var syncing:Task<Void,Never>?
    init(_ location:Home,trial:Bool) {
        self.home = location
        self.trial = trial
        self.engine = SearchEngine(location)
    }
    private let stepper = StepperEngine()
    func stop() {syncing?.cancel()}
    private func verify(_ path:String?) throws -> String {
        guard let input = path,!input.isEmpty,input.hasPrefix("/") else {throw ProgramError("未能读取当前 Eagle 资源库")}
        let file = URL(fileURLWithPath:input).standardizedFileURL
        let roots = try home.sourcePaths()
        guard file.pathExtension.lowercased() == "library",roots.contains(where:{ URL(fileURLWithPath:$0).standardizedFileURL.path == file.path }) else {
            throw ProgramError("请重新打开当前 Eagle 资源库。")
        }
        return file.path
    }
    private func status() -> Info {
        let l = library
        let failures = sourceProblems.prefix(120).map {["title":$0.title,"reason":$0.reason]}
        return [
            "native":true,"legacy":hasArchive,"originals":l.originals, "videos":l.videos, "stills":l.stills, "pages":l.pages,
            "documents":l.documents, "frames":l.frames-l.stills-l.pages,
            "duration":l.duration, "waiting":pending,
            "issues":failures,"unread":sourceProblems.count,"busy":syncing != nil
        ]
    }
    private func begin(_ path:String) async throws -> Info {
        let started = Date()
        let canonical = try verify(path)
        allowedRoot = nil
        try home.prepare()
        let db = try Cache(home.catalog,readOnly:FileManager.default.fileExists(atPath:home.catalog.path))
        Task.detached(priority:.userInitiated) { [engine] in await engine.prepareText() }
        let headers = try db.headers()
        let inventory = CatalogReader.scan([canonical],known:headers)
        guard !inventory.unavailable.contains(canonical) else {throw ProgramError("无法读取当前资源库，请检查 Eagle 的读取权限")}
        var body = [String:RecordHeader]()
        var newFiles = [Media]()
        for var m in inventory.media {
            guard let saved = headers[m.id],m.stamp == saved.asset.stamp, m.root == saved.asset.root,saved.asset.playbackAvailable else {
                newFiles.append(m)
                continue
            }
            m.playbackPath = saved.asset.playbackPath
            m.width = saved.asset.width; m.height = saved.asset.height
            m.fps = saved.asset.fps; m.duration = saved.asset.duration
            body[m.id] = RecordHeader(asset:m,times:saved.times)
        }
        allowedRoot = canonical
        current = []
        thumbnails = db
        library = FilmLibrary(body)
        pending = newFiles.count
        shelves = inventory.shelves
        sourceProblems = inventory.issues
        if let known = try? home.knownFailures() {
            let missing = newFiles.filter { known[$0.id]?.stamp == $0.stamp }
            pending -= missing.count
            sourceProblems += missing.compactMap { known[$0.id]?.issue }
        }
        reference = nil
        await engine.reset()
        hasArchive = !archived().isEmpty
        var out = status()
        out["started"] = Date().timeIntervalSince(started)
        return out
    }
    private func archived() -> [Info] {
        guard let book=try? BoardBook.load(home) else {return []}
        return book.boards.flatMap(\.items).compactMap { entry in
            guard let hit=library.hit(entry.point),hit.media.available() else {return nil}
            var item=tile(hit)
            item["note"]=entry.note
            if let moments=entry.moments {item["moments"]=moments}
            return item
        }
    }
    private func refresh() throws -> Info {
        guard !trial,let path = allowedRoot, syncing == nil else {return status()}
        let lease = try LocalAccess(home,.catalog)
        let home = home
        syncing = Task.detached(priority:.utility) { [weak self] in
            defer {withExtendedLifetime(lease){}}
            var failure:String?
            do {
                let db = try Cache(home.catalog)
                let known = try db.headers()
                let inventory = CatalogReader.scan([path],known:known)
                let plan = try ScanPlan.make(inventory,cache:db,known:known)
                let jobs = plan.pending.filter{$0.root == path}
                var records = plan.cached
                if !jobs.isEmpty {
                    let worker = try Indexer(home:home,cached:plan.cached)
                    let report = await worker.run(jobs) { update in
                        if update.completed%5 == 0 || update.completed == update.total {
                            Wire.write(["event":"progress","stage":"建立索引","done":update.completed,"count":update.total])
                        }
                    }
                    records = report.cached
                    try home.trackFailures(report.failures,attempts:jobs,keep:inventory.media,canceled:report.canceled)
                }
                if !Task.isCancelled,home.hasContext {
                    let work = try ContextIndexer.pending(records,in:db).filter{$0.asset.root==path}
                    if !work.isEmpty {
                        let worker = try ContextIndexer(home:home)
                        _ = await worker.run(work) { n,_,_ in
                            if n%5 == 0 || n == work.count {
                                Wire.write(["event":"progress","stage":"补充画面特征","done":n,"count":work.count])
                            }
                        }
                    }
                }
            } catch {failure = (error as? ProgramError)?.message ?? "更新未完成，请检查素材来源"}
            await self?.finished(path,failure:failure)
        }
        return ["started":true]
    }
    private func finished(_ path:String,failure:String?) async {
        defer {syncing = nil}
        guard allowedRoot == path else {return}
        if let failure { Wire.write(["event":"refreshError","error":failure]);return }
        do {
            var out = try await begin(path)
            out["event"] = "refreshed"
            out["busy"] = false
            Wire.write(out)
        } catch { Wire.write(["event":"refreshError","error":"未能刷新检索结果"]) }
    }
    private func resolve(_ r:Envelope) throws -> RecordHeader {
        guard let id = r.key,let record = library.headers[id],r.stamp == nil || record.asset.stamp == r.stamp,
              record.asset.available() else {throw ProgramError("原件已经移动或替换，请先更新素材库")}
        return record
    }
    private func position(_ r:Envelope,_ h:RecordHeader) -> Point {
        Point(h.asset,r.time ?? 0,until:r.end)
    }
    private func tile(_ hit:Hit) -> Info {
        let m = hit.media
        return [
            "key":m.id,"id":m.sourceID,"stamp":m.stamp,"title":m.title,"by":m.author,"video":m.video,
            "page":m.page ?? 0,"pageCount":m.pageCount ?? 0,"ratio":m.aspect,
            "size":m.extentLabel,"duration":m.duration,"step":m.frameStep,"star":m.stars ?? 0,
            "n":hit.number,"time":hit.point.time,"end":hit.point.until ?? 0,
            "endN":hit.endNumber ?? -1,"label":hit.subtitle
        ]
    }
    private func results(_ start:Int = 0) -> Info {
        let offset = max(0,min(current.count,start))
        let count = min(current.count-offset,100)
        let items = current[offset..<(offset+count)].map(tile)
        return ["items":items,"total":current.count,"offset":offset,"version":hitsVersion.uuidString]
    }
    private func facets() -> Info {
        var ids = Set<String>()
        var rows = [Info]()
        for h in library.order {
            let m = h.asset
            guard ids.insert(m.sourceID).inserted else {continue}
            var row:Info=["id":m.sourceID,"title":String(m.title.prefix(100)),"folders":m.folderIDs ?? [],"tags":m.labels ?? [],
                 "ext":m.file.pathExtension.lowercased(),"kind":m.video ? "video":m.page == nil ? "still":"pdf",
                 "added":m.added,"duration":m.duration,"w":m.width,"h":m.height,"star":m.stars ?? 0]
            row["site"]=URL(string:m.link)?.host?.lowercased() ?? ""
            row["palette"]=(m.palette ?? []).filter{$0.ratio>=5}.map(\.color)
            row["noted"] = !m.annotation.trimmed.isEmpty || !(m.markers ?? []).isEmpty
            row["markers"] = (m.markers ?? []).compactMap(\.duration)
            rows.append(row)
        }
        let folders = shelves.map { ["id":$0.id,"path":$0.path,"parent":$0.parent,"name":$0.name] }
        return ["rows":rows,"folders":folders]
    }
    private func find(_ r:Envelope) async throws -> Info {
        var q = SearchRequest()
        q.scope = ["video":MediaScope.video,"still":.still,"pdf":.paper][r.scope ?? ""] ?? .all
        q.mode = ["words":SearchMode.words,"sequence":.passage][r.mode ?? ""] ?? .scene
        q.referenceMode = ["color":ReferenceMode.color,"layout":.layout][r.style ?? ""] ?? .subject
        q.aspect = ["wide":AspectChoice.landscape,"tall":.portrait,"square":.square][r.aspect ?? ""] ?? .all
        q.spread = (r.sort ?? "diverse") == "diverse"
        q.useTerms = r.assist
        q.clue = r.cue
        q.nextClue = r.secondCue
        q.text = String((r.query ?? "").prefix(512))
        q.second = String((r.after ?? "").prefix(512))
        q.maximumGap = min(30,max(1,r.gap ?? 6))
        let ids = r.ids.map { Set($0) }
        if r.mode == "sequence",q.activeText.isEmpty || q.second.trimmed.isEmpty {
            throw ProgramError("请分别描述前后的两幅画面")
        }
        let ticket = library
        let found = try await engine.find(q,library:ticket,reference:r.mode == "reference" ? reference : nil,in:ids,notes:r.notes ?? [:])
        guard ticket === library else {throw ProgramError("素材库已更新，请重新搜索")}
        current = Hit.arrange(found,by:r.sort,ratings:r.ratings)
        hitsVersion = UUID()
        return results()
    }
    private func encodeThumb(_ image:CGImage,quality:Double = 0.83) throws -> String {
        "data:image/jpeg;base64," + (try Pixels.encode(image,quality:quality)).base64EncodedString()
    }
    private func preview(_ r:Envelope) async throws -> Info {
        let h = try resolve(r),m = h.asset
        var out:Info = [
            "item":tile(Hit(h,point:position(r,h))),
            "tags":Array(m.tags.prefix(9)).map(\.labelText),"times":h.times,
            "source":!m.link.isEmpty,"site":URL(string:m.link)?.host ?? "",
            "labels":Array((m.labels ?? []).prefix(12)).map(\.labelText),
            "palette":Array((m.palette ?? []).prefix(6)).map(\.color),
            "markers":(m.markers ?? []).compactMap{ mark -> Info? in
                guard let t=mark.duration,t>=0,t<=m.duration else {return nil}
                return ["time":t,"text":mark.annotation ?? ""]
            }
        ]
        if let match = current.first(where:{$0.media.id == m.id && abs(($0.point.time)-(r.time ?? 0))<0.002}) {
            out["other"] = match.others.map{h.times[$0]}
        }
        if m.video {out["url"] = m.playbackFile.absoluteString}
        else if m.page == nil && m.file.pathExtension.lowercased() != "svg" {
            out["url"] = m.file.absoluteString
        }
        if m.page != nil || m.file.pathExtension.lowercased()=="svg" {
            let frame = try await Frames.read(m,at:0,maxSide:1800)
            out["poster"] = "data:image/png;base64," + (try Pixels.encode(frame.image)).base64EncodedString()
        } else if let data = try thumbnails?.thumbnail(m.id,h.nearest(r.time ?? 0)) {
            out["poster"] = "data:image/jpeg;base64," + data.base64EncodedString()
        }
        return out
    }
    private func reference(_ r:Envelope) async throws -> Info {
        let ref:Reference
        if let text = r.picture {
            guard let data = Data(base64Encoded:text),data.count <= 16*1024*1024,
                  let src = CGImageSourceCreateWithData(data as CFData,nil),
                  let photo = CGImageSourceCreateThumbnailAtIndex(src,0,[
                    kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:1300,
                    kCGImageSourceCreateThumbnailWithTransform:true] as CFDictionary) else {throw ProgramError("参考图无法读取，请换一张图片")}
            ref = Reference(photo)
        } else {
            let h = try resolve(r)
            let frame = try await Frames.read(h.asset,at:r.time ?? 0,maxSide:980)
            ref = Reference(frame.image,mediaID:h.asset.id,title:h.asset.title)
        }
        reference = ref
        return ["image":try encodeThumb(ref.cg,quality:0.69),"name":ref.title]
    }
    private func strip(_ r:Envelope) async throws -> Info {
        let h = try resolve(r)
        let p = position(r,h)
        guard let end = p.until else {throw ProgramError("请先选一段视频")}
        let amount = min(12,max(2,r.count ?? 4))
        let items = try await SequenceMaker.make(h.asset,start:p.time,end:end,count:amount,mode:r.even == true ? .even:.change,fixed:r.sample)
        let out:[Info] = try items.map { ["time":$0.time,"image":try encodeThumb($0.image)] }
        return ["slices":out]
    }
    private func frame(_ r:Envelope) async throws -> Info {
        let h = try resolve(r)
        let bitmap = try await Frames.read(h.asset,at:r.time ?? 0,maxSide:r.quality == "high" ? 1800:480)
        return ["time":bitmap.time,"image":try encodeThumb(bitmap.image)]
    }
    private func samples(_ req:Envelope,_ r:RecordHeader,_ p:Point) throws -> [Double]? {
        guard let times = req.sample,!times.isEmpty else {return nil}
        guard let end = p.until,r.asset.video,(2...16).contains(times.count),
              times.allSatisfy({$0.isFinite && $0 >= max(0,p.time-r.asset.frameStep*1.5) && $0 <= end+r.asset.frameStep*1.5}),
              zip(times,times.dropFirst()).allSatisfy({$0 < $1}) else {throw ProgramError("请先更新选区里的分镜")}
        return times
    }
    private func deliver(_ req:Envelope) async throws -> Info {
        let r = try resolve(req), p = position(req,r)
        let times = try samples(req,r,p)
        let image:CGImage
        if let times {
            let sheet = try await SheetSource.motion(r.asset,points:times)
            image = try sheet.render()
        } else {
            image = try await Frames.read(r.asset,at:p.time).image
        }
        let data = try Pixels.encode(image)
        let name = trial ? "Reelmap-QA-"+home.root.path.digest : ""
        return try await MainActor.run {
            let pb:NSPasteboard = name.isEmpty ? .general : NSPasteboard(name:NSPasteboard.Name(name))
            pb.clearContents()
            guard pb.setData(data,forType:.png) else {throw ProgramError("无法写入剪贴板")}
            return ["width":image.width,"height":image.height,"bytes":data.count]
        }
    }

    private func batch(_ request:Envelope) async throws -> Info {
        guard let selections=request.chosen,!selections.isEmpty else {throw ProgramError("请先选择画面")}
        var batch=Board(title:"Reelmap")
        for chosen in selections {
            let info=Envelope(seq:0,op:"item",key:chosen.key,stamp:chosen.stamp,time:chosen.time,end:chosen.end,sample:chosen.moments)
            let header=try resolve(info), point=position(info,header)
            let slices=try samples(info,header,point)
            batch.items.append(Clipping(media:header.asset,point:point,note:String((chosen.note ?? "").prefix(12000)),moments:slices))
        }
        if request.op=="export" {
            guard let directory=request.directory,directory.hasPrefix("/") else {throw ProgramError("请先选择导出位置")}
            let dest=URL(fileURLWithPath:directory,isDirectory:true).standardizedFileURL.resolvingSymlinksInPath()
            guard !dest.pathComponents.contains(where:{$0.lowercased().hasSuffix(".library")}),
                (try? dest.resourceValues(forKeys:[.isDirectoryKey]).isDirectory)==true else { throw ProgramError("请选一个 Eagle 资源库以外的文件夹。") }
            let url=try await Exporter.writeBoard(batch,library:library,parent:dest)
            return ["name":url.lastPathComponent,"count":batch.items.count]
        }
        let bitmap=try await SheetSource.board(batch,library:library).render()
        let png=try Pixels.encode(bitmap)
        let name=trial ? "Reelmap-QA-"+home.root.path.digest : ""
        return try await MainActor.run {
            let pb:NSPasteboard = name.isEmpty ? .general : NSPasteboard(name:NSPasteboard.Name(name))
            pb.clearContents()
            guard pb.setData(png,forType:.png) else {throw ProgramError("无法写入剪贴板")}
            return ["width":bitmap.width,"height":bitmap.height]
        }
    }
    func serve(_ req:Envelope) async throws -> Info {
        if req.op == "begin" {return try await begin(req.root ?? "")}
        guard allowedRoot != nil else {throw ProgramError("请先连接当前 Eagle 资源库")}
        switch req.op {
        case "state":return status()
        case "facets":return facets()
        case "archive":return ["items":archived()]
        case "topics":
            let probes=Array((req.topics ?? []).prefix(8)).map{String($0.prefix(56))}
            return try await engine.probe(probes,library:library)
        case "export","contact":return try await batch(req)
        case "refresh":return try refresh()
        case "stop":syncing?.cancel();return ["ok":true]
        case "find":return try await find(req)
        case "more":return results(req.offset ?? 0)
        case "preview":return try await preview(req)
        case "reference":return try await reference(req)
        case "strip":return try await strip(req)
        case "step":
            let item = try resolve(req).asset
            guard item.video else {throw ProgramError("当前素材没有视频轨道")}
            let value = await stepper.time(item,from:item.limit(req.time ?? 0),step:min(1000,max(-1000,req.steps ?? 1)))
            return ["time":value]
        case "frame":return try await frame(req)
        case "copy": return try await deliver(req)
        case "thumbs":
            let files = try (req.thumbs ?? []).prefix(50).map { t -> String in
                guard let r=library.headers[t.key],r.times.indices.contains(t.n),
                      let data = try thumbnails?.thumbnail(t.key,t.n) else {return ""}
                return "data:image/jpeg;base64," + data.base64EncodedString()
            }
            return ["images":files]
        default:throw ProgramError("这项操作暂不支持")
        }
    }
}
