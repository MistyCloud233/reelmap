import Foundation
import AVFoundation
import CoreGraphics
import Accelerate

struct TestFailure: Error { let message:String }
func expect(_ b:Bool,_ description:String) throws {
    if !b { throw TestFailure(message:description) }
    print("PASS",description)
    fflush(stdout)
}

@main struct CoreChecks {
    static func main() async {
        do { try await run() }
        catch { print("FAIL",error); exit(1) }
    }
    static func run() async throws {
        let models = URL(fileURLWithPath:CommandLine.arguments[1])
        let base = URL(fileURLWithPath:CommandLine.arguments[2],isDirectory:true).appendingPathComponent(UUID().uuidString+".noindex")
        let home = Home(root:base.appendingPathComponent("state"),models:models)
        let fm = FileManager.default
        try home.prepare()
        defer { try? fm.removeItem(at:base) }
        let original = CatalogReader.scan([CommandLine.arguments[3]])
        guard let clip = original.media.first(where:{$0.video && $0.duration > 5 && $0.duration < 16}),
              let still = original.media.first(where:{!$0.video && $0.file.pathExtension == "jpg"}),
              let other = original.media.last(where:{!$0.video && $0.file.pathExtension == "jpg"}) else { throw TestFailure(message:"Need a short clip and two JPGs") }
        let folder = base.appendingPathComponent("testing")
        try fm.createDirectory(at:folder,withIntermediateDirectories:true)
        let file = folder.appendingPathComponent("合上的书.mp4")
        let a = folder.appendingPathComponent("杂志 A.jpg")
        let b = folder.appendingPathComponent("内页 02.jpg")
        try fm.copyItem(at:clip.file,to:file)
        try fm.copyItem(at:still.file,to:a)
        try fm.copyItem(at:other.file,to:b)
        try fm.createSymbolicLink(at:folder.appendingPathComponent("skip.jpg"),withDestinationURL:a)
        let roots = [folder.path]
        try home.save(roots,at:home.folders)
        try expect(try home.sourcePaths() == roots,"source persistence")
        let files = CatalogReader.scan(roots)
        try expect(files.media.count == 3,"folder inventory and symlink exclusion")
        let db = try Cache(home.catalog)
        let first = try ScanPlan.make(files,cache:db)
        let scanner = try Indexer(home:home,cached:[:])
        let firstBatch = await scanner.run([first.pending.first(where:{!$0.video})!]) { _ in }
        try expect(firstBatch.cached.count == 1,"atomic commit after one item")
        let reopened = try Cache(home.catalog)
        let second = try ScanPlan.make(CatalogReader.scan(try home.sourcePaths()),cache:reopened)
        try expect(second.cached.count == 1 && second.pending.count == 2,"resume skips previous work")
        let resume = try Indexer(home:home,cached:second.cached)
        let report = await resume.run(second.pending) { _ in }
        try expect(report.cached.count == 3 && report.failures.isEmpty,"resume reads photographs and film")
        let third = try ScanPlan.make(CatalogReader.scan(roots),cache:reopened)
        try expect(third.pending.isEmpty && third.cached.count == 3,"repeating refresh is idempotent")
        let library = FilmLibrary(third.cached)
        let engine = SearchEngine(home)
        var r = SearchRequest()
        r.text = "手在翻书"
        let hits = try await engine.find(r,library:library)
        try expect(hits.count == 3 && hits.allSatisfy({$0.score.isFinite}),"semantic search has finite scores")
        let rec = library.order.first(where:{$0.asset.video})!
        let item = rec.asset
        try await additional(home:home,library:library,source:item,original:original,cache:reopened,root:base)
        let p = Point(item,rec.times[rec.times.count/2])
        let raw = try await Frames.read(item,at:p.time)
        try expect(abs(p.time-raw.time)<0.0001,"cached moment opens on original exposure")
        try expect(p.eagleLink?.absoluteString=="eagle://item/"+item.sourceID,"Eagle source link")
        let observations=try await engine.probe(["书籍","人像"],library:library)
        try expect((observations["ids"] as? [String])?.count==3 && (observations["scores"] as? [[Int]])?.count==2,"topic evidence samples each original once")
        let match = try await engine.find(SearchRequest(),library:library,reference:Reference(raw.image))
        try expect(match.first?.media.id == item.id,"reverse search returns original video")
        r.mode = .words
        r.text = "杂志 A"
        let exact = try await engine.find(r,library:library)
        try expect(exact.count == 1 && exact[0].media.file.standardizedFileURL.resolvingSymlinksInPath() == a.standardizedFileURL.resolvingSymlinksInPath(),"exact metadata filter")
        r.text = "绝不可能撞上的关键词9876"
        let empty = try await engine.find(r,library:library)
        try expect(empty.isEmpty,"empty keyword results")
        r.mode = .passage
        r.text = "黑色"
        r.second = "白色"
        let transition = try await engine.find(r,library:library)
        try expect(transition.allSatisfy({$0.media.video && ($0.point.until ?? -1)>$0.point.time}),"transition endpoints are chronological")
        let begin = 0.15, end = min(item.duration-0.15,4.7)
        let range = Point(item,begin,until:end)
        let selection = try await SequenceMaker.make(item,start:begin,end:end,count:4,mode:.change)
        let times = selection.map(\.time)
        try expect(times.count == 4 && zip(times,times.dropFirst()).allSatisfy({$0<$1}),"chronological four-frame breakdown")
        let restored = try await SequenceMaker.make(item,start:begin,end:end,count:4,mode:.change,fixed:times)
        try expect(restored.map(\.time) == times,"saved strip returns to the same exposures")
        var book = BoardBook()
        let entry = Clipping(media:item,point:range,note:"仅供本机测验",moments:times)
        book.active.add(entry)
        book.active.add(entry)
        book.active.add(Clipping(media:exact[0].media,point:exact[0].point))
        try book.save(home)
        try expect(try BoardBook.load(home)==book && book.active.items.count == 2,"saved notes, collection and deduplication")
        try checkConflict(book,home)
        let pack = try await Exporter.writeBoard(book.active,library:library,parent:base)
        let pack2 = try await Exporter.writeBoard(book.active,library:library,parent:base)
        try expect(pack != pack2 && fm.fileExists(atPath:pack.path),"export never overwrites earlier output")
        let note = try String(contentsOf:pack.appendingPathComponent("出处.md"),encoding:.utf8)
        try expect(note.contains(range.eagleLink!.absoluteString) && note.contains(entry.note),"reusable link and note in export")
        let stills = try fm.contentsOfDirectory(atPath:pack.appendingPathComponent("001").path)
        try expect(stills.count == 4 && times.allSatisfy{note.contains($0.clock(3))},"individual frame PNGs and timecodes in credits")
        try expect(Media.creditLink("https://example.org/works?key=hidden#secret") == "https://example.org/works","strip tracking from shared links")
        try expect(Media.creditLink("https://www.youtube.com/watch?v=aA01_345-67&key=hidden") == "https://www.youtube.com/watch?v=aA01_345-67","retain public video IDs")
        let png = Pixels.dimensions(url:pack.appendingPathComponent("001.png"))
        try expect(png?.0 == 3000 && (png?.1 ?? 0)>500,"native high resolution sheet")
        try fm.removeItem(at:b)
        let deleted = try ScanPlan.make(CatalogReader.scan(roots),cache:reopened)
        try expect(deleted.cached.count == 2 && (try reopened.counts()).0 == 2,"missing items removed only from index")
        let stamp = item.stamp
        try fm.setAttributes([.modificationDate:Date(timeIntervalSinceNow:2)],ofItemAtPath:file.path)
        let changed = try ScanPlan.make(CatalogReader.scan(roots),cache:reopened)
        try expect(changed.pending.count == 1 && changed.pending[0].stamp != stamp,"file replacement invalidates cache")
        try expect(!item.available(),"stale files fail closed")
        try expect(try reopened.check()=="ok","SQLite integrity")
        try expect(clip.available() && still.available() && other.available(),"source files unchanged")
        let wordpiece = try WordPiece(file:models.appendingPathComponent("vocab.txt"))
        let vocab = wordpiece.encode("一本翻开的书")
        try expect(vocab.count == 64 && Array(vocab.prefix(8)) == [101,671,3315,5436,2458,4638,741,102],"Chinese WordPiece parity")
        try expect(wordpiece.encode(String(repeating:"书",count:1024)).last == 102,"long input boundary")
        try expect(Media.safeWebLink("javascript:alert(1)").isEmpty && Media.safeWebLink("file:///etc/hosts").isEmpty,"untrusted schemes blocked")
        print("All core checks passed")
    }
}
