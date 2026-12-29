import Foundation
import CoreGraphics
import AVFoundation

extension CoreChecks {
    static func additional(home:Home, library:FilmLibrary, source:Media, original:Inventory,
                           cache:Cache, root:URL) async throws {
        let photos = library.order.filter{!$0.asset.video}
        let ctx = try ContextIndexer(home:home)
        let issues = await ctx.run(photos) {_,_,_ in}
        let pending = try ContextIndexer.pending(library.headers,in:cache)
        try expect(issues.isEmpty && pending.allSatisfy(\.asset.video) && !pending.isEmpty,"partial context pass resumes on missing records")
        let more = await ctx.run(pending) {_,_,_ in}
        let complete = try ContextIndexer.pending(library.headers,in:cache)
        let matrix = ContextMatrix(library.order,db:cache)
        try expect(more.isEmpty && complete.isEmpty && matrix?.index.count == library.frames,"context index covers every frame")
        let search = SearchEngine(home)
        var q = SearchRequest()
        q.text = "手在翻书"
        let matches = try await search.find(q,library:library,in:Set([source.sourceID]))
        try expect(matches.count==1 && matches.first?.media.id==source.id,"selected source and real bilingual features")
        let none = try await search.find(q,library:library,in:Set<String>())
        try expect(none.isEmpty,"an empty selection never broadens into whole library")
        let moving = library.headers[source.id]!.times
        let stepper = StepperEngine()
        let at = moving[moving.count/2]
        let next = await stepper.time(source,from:at,step:1)
        let back = await stepper.time(source,from:next,step:-1)
        try expect(next>at && abs(back-at)<0.002,"presentation order step and reverse")
        let model = try ContextQuery(home.supplementary)
        let tokens = try model.tokens("红色的封面")
        try expect(tokens.count==64 && tokens.contains(1) && tokens.last==0,"SentencePiece end and padding")
        try expect(DesignTerms.expanded("黑白的建筑平面图")?.contains("floor plan")==true && DesignTerms.expanded("翻开的书")=="open book","design vocabulary resolves ambiguous descriptions")
        let red = 3*16, white=63, start=Feature.colorRange.lowerBound
        var palette=[Float](repeating:0,count:Feature.full*3)
        palette[start+red]=0.29
        palette[start+white]=0.95
        palette[Feature.full+start+red]=0.29
        palette[Feature.full+start]=0.95
        palette[Feature.full*2+start+red]=0.95
        palette[Feature.full*2+start+white]=0.29
        var scores=[Float](repeating:0,count:3)
        PaletteHint("白底红字")?.apply(&scores,to:palette)
        try expect(scores[0]>scores[1] && scores[0]>scores[2] && PaletteHint("不要红底") == nil,"background and ink distinguish reversed colors")
        let local = try LocalAccess(home,.catalog)
        var collision=false
        do { _ = try LocalAccess(home,.catalog) } catch {collision=true}
        withExtendedLifetime(local){}
        try expect(collision,"concurrent writers on the same index are excluded")
        let fm=FileManager.default
        let sample=root.appendingPathComponent("sample.library")
        let base=sample.appendingPathComponent("images",isDirectory:true)
        try fm.createDirectory(at:base,withIntermediateDirectories:true)
        let json:[String:Any]=["folders":[["id":"root","name":"private","password":"locked","children":[["id":"nested","name":"child"]]]]]
        try JSONSerialization.data(withJSONObject:json).write(to:sample.appendingPathComponent("metadata.json"))
        func file(_ id:String,folder:String="",deleted:Bool=false,symbolic:Bool=false) throws {
            let dir=base.appendingPathComponent(id+".info",isDirectory:true)
            try fm.createDirectory(at:dir,withIntermediateDirectories:true)
            let jpg=dir.appendingPathComponent("demo.jpg")
            if symbolic {try fm.createSymbolicLink(at:jpg,withDestinationURL:photos[0].asset.file)}
            else if !fm.fileExists(atPath:jpg.path) {try fm.copyItem(at:photos[0].asset.file,to:jpg)}
            let record:[String:Any]=["id":id,"name":"demo","ext":"jpg","isDeleted":deleted,"folders":folder.isEmpty ? []:[folder]]
            try JSONSerialization.data(withJSONObject:record).write(to:dir.appendingPathComponent("metadata.json"))
        }
        try file("OK");try file("LOCK",folder:"nested");try file("TRASH",deleted:true);try file("LINK",symbolic:true)
        let first=CatalogReader.scan([sample.path])
        try expect(first.media.map(\.id)==["OK"] && first.locked==1,"ignore locked descendants, trash, symlink originals")
        try file("OK",folder:"root")
        let newer=CatalogReader.scan([sample.path],known:["OK":RecordHeader(asset:first.media[0],times:[0])])
        try expect(newer.media.isEmpty && newer.locked==2,"cached path never bypasses changed visibility")
        if let document=original.media.first(where:{$0.page==1 && ($0.pageCount ?? 0)>1}) {
            let page = try await Frames.read(document,at:0,maxSide:640)
            try expect(max(page.image.width,page.image.height)==640 && document.sourceID != document.id,"PDF page rendering and shared source identity")
        }
        if let vector=original.media.first(where:{$0.file.pathExtension.lowercased()=="svg"}) {
            let image = try await Frames.read(vector,at:0,maxSide:500)
            try expect(image.image.width>0 && image.image.height>0,"SVG thumbnail rendered locally")
        }
        // Produce an HEVC test container from a copied source only when FFmpeg is available.
        if fm.isExecutableFile(atPath:"/opt/homebrew/bin/ffmpeg") {
            let dest=root.appendingPathComponent("format-check.mp4")
            let process=Process()
            process.executableURL=URL(fileURLWithPath:"/opt/homebrew/bin/ffmpeg")
            process.arguments=["-nostdin","-loglevel","error","-f","lavfi","-i","testsrc2=size=320x240:rate=24","-t","1","-c:v","hevc_videotoolbox","-tag:v","hev1","-n",dest.path]
            process.standardError=FileHandle.nullDevice
            try process.run()
            process.waitUntilExit()
            if process.terminationStatus==0,let clip=Media.local(dest,root:root.path) {
                let before=try Data(contentsOf:dest)
                let playable=try await Compatibility.playback(clip,home:home)
                let shot=try await Frames.read(playable,at:0.5,maxSide:200)
                let after=try Data(contentsOf:dest)
                try expect(before==after && playable.playbackAvailable && shot.image.width==200,"HEVC fallback does not change imported bytes")
            }
        }
    }

    static func checkConflict(_ book:BoardBook,_ home:Home) throws {
        var newer=book
        newer.active.title="另一端的笔记"
        try newer.commit(over:book,to:home)
        var failed=false
        do {try book.commit(over:book,to:home)} catch {failed=true}
        let result=try BoardBook.load(home)
        try expect(failed && result==newer,"stale application state cannot overwrite a new plugin edit")
        try book.commit(over:newer,to:home)
    }
}
