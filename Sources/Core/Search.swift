import Foundation
import CoreGraphics
import Accelerate

enum SearchMode: String, Codable, CaseIterable {
    case scene = "找画面"
    case passage = "找转场"
    case words = "查标题和标签"
}
enum MediaScope: String, Codable, CaseIterable {
    case all = "全部"
    case video = "视频"
    case still = "图片"
    case paper = "PDF"
}
enum AspectChoice: String, Codable, CaseIterable {
    case all = "所有画幅"
    case landscape = "横向"
    case portrait = "竖向"
    case square = "方形"
}
enum ReferenceMode: String, Codable, CaseIterable {
    case subject = "内容"
    case layout = "构图"
    case color = "配色"
}

struct SearchRequest: Hashable, Codable {
    var useTerms:Bool?
    var clue:DesignCue?
    var nextClue:DesignCue?
    var ordering:String?
    var mode = SearchMode.scene
    var text = ""
    var second = ""
    var scope = MediaScope.all
    var aspect = AspectChoice.all
    var referenceMode = ReferenceMode.subject
    var maximumGap = 6.0
    var spread = true
    var shuffle: UInt64 = 0
    var folder = ""
    var activeText: String { text.trimmed }
    var isTransition: Bool { mode == .passage && !activeText.isEmpty && !second.trimmed.isEmpty }
    var isEmpty: Bool { activeText.isEmpty && (mode != .passage || second.trimmed.isEmpty) }
}

struct Point: Hashable, Codable {
    let assetID: String
    let stamp: String
    let time: Double
    var until: Double?
    init(_ item:Media, _ time:Double, until:Double? = nil) {
        self.assetID = item.id
        self.stamp = item.stamp
        self.time = item.limit(time)
        self.until = until.map(item.limit).flatMap { $0 > item.limit(time)+0.001 ? $0 : nil }
    }
    func corresponds(_ other:Point) -> Bool {
        assetID == other.assetID && stamp == other.stamp && abs(time-other.time) < 0.01 && abs((until ?? -1)-(other.until ?? -1)) < 0.01
    }
    var label: String {
        if let until { return time.clock() + "–" + until.clock() }
        return time.clock()
    }
    var eagleLink: URL? {
        let original = String(assetID.prefix(while:{$0 != "~"}))
        guard original.range(of:#"^[a-zA-Z0-9_-]+$"#,options:.regularExpression) != nil else { return nil }
        return URL(string:"eagle://item/"+original)
    }
}

struct Hit: Identifiable, Hashable {
    var key: String?
    let media: Media
    let point: Point
    let number: Int
    let endNumber: Int?
    var others: [Int]
    var score: Float
    var id: String { key ?? media.id }
    var aspect: Double {
        if point.until != nil { return min(3.4,max(1.05,media.aspect*2)) }
        return max(0.47,min(2.35,media.aspect))
    }
    var subtitle: String {
        if media.video { return point.label }
        return media.extentLabel
    }

    init(_ record:RecordHeader, number:Int, end:Int? = nil, score:Float = 0, others:[Int] = []) {
        media = record.asset
        self.number = number
        self.endNumber = end
        self.point = Point(media,record.times[number],until:end.map { record.times[$0] })
        self.others = others
        self.score = score
    }
    init(_ record:RecordHeader, point:Point, key:String? = nil) {
        self.key = key
        self.point = point
        media = record.asset
        number = record.nearest(point.time)
        endNumber = point.until.map { record.nearest($0) }
        others = []
        score = 0
    }
}

final class FilmLibrary: @unchecked Sendable {
    static let empty = FilmLibrary([:])
    let headers: [String:RecordHeader]
    let order: [RecordHeader]
    let frames: Int
    let videos: Int
    let pages: Int
    let documents: Int
    var stills:Int {order.count-videos-pages}
    var originals:Int {order.count-pages+documents}
    let duration: Double
    let grouped: [String:[String]]
    init(_ headers: [String:RecordHeader]) {
        self.headers = headers
        order = headers.values.filter { !$0.times.isEmpty }.sorted {
            $0.asset.added == $1.asset.added ? $0.asset.id < $1.asset.id : $0.asset.added > $1.asset.added
        }
        frames = order.reduce(0) { $0 + $1.times.count }
        videos = order.reduce(0) { $0 + ($1.asset.video ? 1 : 0) }
        pages = order.reduce(0) { $0 + ($1.asset.page == nil ? 0 : 1) }
        documents = order.reduce(0) { $0 + ($1.asset.page == 1 ? 1 : 0) }
        duration = order.reduce(0) { $0 + $1.asset.duration }
        var groups = [String:[String]]()
        for r in order { groups[r.asset.series,default:[]].append(r.asset.id) }
        for entry in order where entry.asset.page == 1 {
            let key = entry.asset.sourceID
            groups[key]?.sort { (headers[$0]?.asset.page ?? 0) < (headers[$1]?.asset.page ?? 0) }
        }
        grouped = groups
    }
    func hit(_ point:Point, key:String? = nil) -> Hit? {
        guard let record = headers[point.assetID], !record.times.isEmpty, record.asset.stamp == point.stamp else { return nil }
        return Hit(record,point:point,key:key)
    }
}

struct Reference {
    let id: UUID
    let cg: CGImage
    let mediaID: String?
    let title: String
    init(_ cg: CGImage, mediaID:String? = nil, title:String = "参考图") {
        self.id = UUID()
        self.cg = cg
        self.mediaID = mediaID
        self.title = title
    }
}

private final class Matrix {
    let data:[Float]
    let rows:Int
    let context:ContextMatrix?
    init(_ library: FilmLibrary, url:URL) throws {
        let cache = try Cache(url,readOnly:true)
        rows = library.frames
        var buffer = [Float]()
        buffer.reserveCapacity(rows*Feature.full)
        try cache.appendVectors(library.order.map { ($0.asset.id,$0.asset.stamp,$0.times.count) }, into:&buffer)
        data = buffer
        context = ContextMatrix(library.order,db:cache)
    }
    func scores(_ query:[Float]) -> [Float] {
        guard query.count == Feature.full, rows > 0, rows < Int(Int32.max) else { return [] }
        var scores = [Float](repeating:0,count:rows)
        cblas_sgemv(CblasRowMajor, CblasNoTrans, Int32(rows), Int32(Feature.full),
                    1, data, Int32(Feature.full), query, 1, 0, &scores, 1)
        return scores
    }
}

actor SearchEngine {
    let home: Home
    private let wording = Wording()
    private var contextModel:ContextQuery?
    private var textModel: TextEncoder?
    private var imageModel: VisionEncoder?
    private var matrix: Matrix?
    private var loaded: FilmLibrary?
    private var textCache = [String:[Float]]()
    private var referenceCache: (id:UUID, v:[Float])?
    private var words = [String:(String,String,String)]()
    private var clues = [String:String]()

    init(_ home: Home) { self.home = home }
    func reset() {
        matrix = nil
        loaded = nil
        words = [:]
        clues = [:]
    }
    func releaseModels() {
        textModel = nil
        contextModel = nil
        imageModel = nil
        referenceCache = nil
    }
    private func load(_ library: FilmLibrary) throws -> Matrix {
        if loaded !== library { reset(); loaded = library }
        if let matrix { return matrix }
        let result = try Matrix(library,url:home.catalog)
        matrix = result
        return result
    }
    private func text(_ value: String) throws -> [Float] {
        if let v = textCache[value] { return v }
        if textModel == nil { textModel = try TextEncoder(models:home.models) }
        guard let textModel else { throw ProgramError("未找到文字检索模型") }
        let v = try textModel.vector(value) + [Float](repeating:0,count:Feature.full-Feature.semantic)
        if textCache.count > 64 { textCache.removeAll(keepingCapacity:true) }
        textCache[value] = v
        return v
    }

    // One representative per original, even for long films and multi-page PDFs.
    // Compare a uniformly spaced sample against a small group of candidate topics.
    func probe(_ prompts:[String],library:FilmLibrary) throws -> [String:Any] {
        guard !library.order.isEmpty,!prompts.isEmpty else {return ["ids":[String](),"scores":[[Int]]()]}
        if loaded !== library {reset();loaded=library}
        let matrix = try load(library)
        let stride=max(1,(library.originals+2047)/2048)
        var offset=0,idx=0,ids=[String](),offsets=[Int]()
        for h in library.order {
            defer {offset += h.times.count}
            if (h.asset.page ?? 1)>1 {continue}
            defer {idx+=1}
            if idx%stride != 0 {continue}
            ids.append(h.asset.sourceID)
            offsets.append((offset+h.times.count/2)*Feature.full)
        }
        let vectors=try prompts.map {try text($0)}
        let scores=matrix.data.withUnsafeBufferPointer { data in
            vectors.map { vector in
                vector.withUnsafeBufferPointer { v in
                    offsets.map { at in
                        guard at+Feature.semantic<=data.count,v.count>=Feature.semantic else {return 0}
                        let value=cblas_sdot(Int32(Feature.semantic),data.baseAddress!+at,1,v.baseAddress!,1)
                        return value.isFinite ? Int((value*100000).rounded()):0
                    }
                }
            }
        }
        return ["ids":ids,"scores":scores]
    }

    private func byExample(_ reference:Reference, mode:ReferenceMode) throws -> [Float] {
        var v: [Float]
        if let cache = referenceCache, cache.id == reference.id {
            v = cache.v
        } else {
            if imageModel == nil { imageModel = try VisionEncoder(models:home.models,query:true) }
            guard let imageModel else { throw ProgramError("未找到图片检索模型") }
            v = try imageModel.vector(reference.cg) + Feature.appearance(reference.cg)
            referenceCache = (reference.id,v)
        }
        let factors: (Float,Float,Float)
        switch mode {
        case .subject: factors = (1,0.06,0.055)
        case .layout: factors = (0.12,0.9,0.02)
        case .color: factors = (0.08,0.01,0.96)
        }
        for i in 0..<Feature.semantic { v[i] *= factors.0 }
        for i in Feature.shapeRange { v[i] *= factors.1 }
        for i in Feature.colorRange { v[i] *= factors.2 }
        return v
    }

    private func blend(_ matrix:Matrix, _ primary:[Float], _ weight:Float = 0.5,
                       supplementary:(ContextQuery)throws ->[Float]) -> [Float] {
        guard let more = matrix.context,more.index.count >= max(1,matrix.rows/2),!Task.isCancelled else {return primary}
        if contextModel == nil { contextModel = try? ContextQuery(home.supplementary) }
        guard let contextModel,let second = try? supplementary(contextModel) else {return primary}
        let addition = standardized(more.scores(second))
        guard addition.count == more.index.count else {return primary}
        if addition.count == primary.count {
            return vDSP.add(vDSP.multiply(1-weight,primary),vDSP.multiply(weight,addition))
        }
        var result = primary
        for (i,j) in more.index.enumerated() {result[j] = primary[j]*(1-weight)+addition[i]*weight}
        return result
    }
    private func descriptive(_ query:String,_ matrix:Matrix,caption:String? = nil,pair:Bool = false,guide:DesignCue? = nil) throws -> [Float] {
        let primary = try standardized(matrix.scores(text(query)))
        if let guide,!guide.prompt.isEmpty {
            return blend(matrix,primary,0.78) { model in
                let subject = try model.encode(String(guide.prompt.prefix(350)))
                guard !guide.visual.isEmpty else {return subject}
                let appearance = try model.encode(String(guide.visual.prefix(350)))
                return vDSP.add(vDSP.multiply(0.57,subject),vDSP.multiply(0.43,appearance))
            }
        }
        let english = query.unicodeScalars.allSatisfy { $0.value<128 }
        guard let caption else {return blend(matrix,primary,english ? 0.77:0.51) {try $0.encode(query)}}
        if DesignTerms.expanded(query) != nil {return blend(matrix,primary,0.82) {try $0.encode(caption)}}
        // Preserve the Chinese query in both encoders. A second wording helps
        // distinguish a verb from the object shown before and after the verb.
        return blend(matrix,primary,pair ? 0.71:0.63) { model in
            let local = try model.encode(query)
            let plain = try model.encode(caption)
            let framed = try model.encode("a photo of "+caption)
            let alternate = vDSP.add(vDSP.multiply(0.46,plain),vDSP.multiply(0.54,framed))
            return vDSP.add(vDSP.multiply(0.18,local),vDSP.multiply(0.82,alternate))
        }
    }
    // Text encoders start concurrently with a library scan. Matrix loading stays
    // lazy so browsing by filename or by board does not allocate both matrices.
    func prepareText() {
        if textModel == nil {textModel = try? TextEncoder(models:home.models)}
        if home.hasContext,contextModel == nil {contextModel = try? ContextQuery(home.supplementary)}
    }
    func warm(_ library:FilmLibrary) throws {
        guard library.frames > 0 else { return }
        _ = try load(library)
        _ = try text("翻书")
    }

    private func standardized(_ a:[Float]) -> [Float] {
        guard !a.isEmpty else { return [] }
        let mean = vDSP.mean(a)
        let centered = vDSP.add(-mean,a)
        let std = sqrt(vDSP.sumOfSquares(centered)/Float(a.count))
        return vDSP.divide(centered,max(std,0.0001))
    }

    private func accepts(_ request: SearchRequest,_ m:Media) -> Bool {
        if !request.folder.isEmpty && request.folder != m.root { return false }
        if request.mode == .passage { if !m.video { return false } }
        else if (request.scope == .video && !m.video) || (request.scope == .still && (m.video || m.page != nil)) || (request.scope == .paper && m.page == nil) { return false }
        switch request.aspect {
        case .all:return true
        case .landscape:return m.aspect > 1.05
        case .portrait:return m.aspect < 0.95
        case .square:return m.aspect >= 0.95 && m.aspect <= 1.05
        }
    }

    private func nameScore(_ m:Media,terms:[String],additional:[EagleMarker]) -> Float? {
        if words[m.id] == nil {
            words[m.id] = ((m.title+" "+m.name).lookupKey, (m.tags+[m.author,URL(string:m.link)?.host ?? ""]).joined(separator:" ").lookupKey, m.annotation.lookupKey)
        }
        guard let (name,tags,note) = words[m.id] else { return nil }
        var score: Float = 0
        for term in terms {
            if name.contains(term) { score += 3 }
            else if tags.contains(term) { score += 2 }
            else if note.contains(term) || additional.contains(where:{$0.annotation?.lookupKey.contains(term) == true}) { score += 1 }
            else { return nil }
        }
        return score
    }

    private func transition(_ record:RecordHeader,offset:Int,first:[Float],last:[Float],gap:Double) -> Hit? {
        let t = record.times
        guard t.count >= 2 else { return nil }
        var best = -Float.infinity, bi = 0, bj = 0
        for i in 0..<(t.count-1) {
            let a = first[offset+i], b0 = last[offset+i]
            for j in (i+1)..<t.count {
                let delta = t[j]-t[i]
                if delta > gap { break }
                if delta < 0.24 { continue }
                let b = last[offset+j], a1 = first[offset+j]
                // Both endpoints must favor the requested order. Matching the
                // shared noun in an unchanged scene is insufficient evidence.
                let startPreference = a-b0, endPreference = b-a1
                let gain = startPreference+endPreference
                let weak = min(startPreference,endPreference)
                guard gain >= 0.28, weak >= -0.22, min(a-a1,b-b0) > -0.75 else {continue}
                let match = 0.48*min(a,b)+0.26*(a+b)
                let contrast = 0.18*min(gain,4)+0.17*min(weak,1.8)
                let score = match + contrast - Float(delta/gap)*0.16
                if score > best { best = score; bi = i; bj = j }
            }
        }
        guard bi < bj else { return nil }
        return Hit(record,number:bi,end:bj,score:best)
    }

    func find(_ request:SearchRequest, library:FilmLibrary, reference:Reference? = nil, in validIDs:Set<String>? = nil, notes:[String:[EagleMarker]] = [:]) async throws -> [Hit] {
        try Task.checkCancellation()
        guard library.frames > 0 else { return [] }
        if loaded !== library { reset(); loaded = library }
        let q = request.activeText
        let terms = q.split(whereSeparator:\.isWhitespace).map { String($0).lookupKey }
        let photo = request.mode == .scene ? reference : nil
        let aim = request.mode == .passage && q.isEmpty ? request.second.trimmed : q
        let assist = request.useTerms != false
        let guide = assist ? request.clue : nil
        let nextGuide = assist ? request.nextClue : nil
        let anchors = request.mode == .words ? [] : ((guide?.anchors ?? []) + (nextGuide?.anchors ?? [])).prefix(18).map(\.lookupKey).filter{$0.count > 1}
        var scores = [Float](), endScores = [Float]()
        if request.mode != .words && (!aim.isEmpty || photo != nil) {
            let caption = home.hasContext && assist && guide==nil ? await wording.english(aim):nil
            let latter = home.hasContext && assist && nextGuide==nil && request.isTransition ? await wording.english(request.second.trimmed):nil
            try Task.checkCancellation()
            let matrix = try load(library)
            if !aim.isEmpty {
                scores = try descriptive(aim,matrix,caption:caption,pair:request.isTransition,guide:guide)
                if request.isTransition {
                    endScores = try descriptive(request.second.trimmed,matrix,caption:latter,pair:true,guide:nextGuide)
                }
            }
            try Task.checkCancellation()
            if let photo {
                let imageScores = standardized(matrix.scores(try byExample(photo,mode:request.referenceMode)))
                let ex = request.referenceMode == .subject ? blend(matrix,imageScores,0.39) {try $0.encode(photo)} : imageScores
                if scores.isEmpty { scores = ex }
                else {
                    let w: Float = request.referenceMode == .subject ? 0.45 : 0.53
                    scores = vDSP.add(vDSP.multiply(w,ex),vDSP.multiply(1-w,scores))
                }
            }
            if let hint=PaletteHint(aim) {hint.apply(&scores,to:matrix.data)}
            if !endScores.isEmpty,let hint=PaletteHint(request.second) {hint.apply(&endScores,to:matrix.data)}
            guard scores.count == library.frames, endScores.isEmpty || endScores.count == library.frames else {
                throw ProgramError("索引已更新，请再试一次")
            }
        }
        var all = [Hit]()
        var row = 0
        for (rank,record) in library.order.enumerated() {
            if rank % 100 == 0 { try Task.checkCancellation() }
            let n = record.times.count, m = record.asset
            defer { row += n }
            if !accepts(request,m) || m.id == photo?.mediaID { continue }
            if let validIDs,!validIDs.contains(m.sourceID) { continue }
            let before = all.count
            if request.mode == .words && !terms.isEmpty {
                let fresh = notes[m.sourceID] ?? []
                if let value = nameScore(m,terms:terms,additional:fresh) {
                    let marks = fresh + (m.markers ?? [])
                    if m.video,let found = marks.first(where:{mark in
                        guard let t = mark.duration,t.isFinite,t>=0,t<=m.duration,let text = mark.annotation?.lookupKey else {return false}
                        return terms.allSatisfy{text.contains($0)}
                    }),let time = found.duration {
                        var match = Hit(record,point:Point(m,time))
                        match.score = value + 1
                        all.append(match)
                    } else { all.append(Hit(record,number:min(n/4,n-1),score:value)) }
                }
            } else if scores.isEmpty {
                let seed = request.shuffle
                var h = seed ^ 1469598103934665603
                if seed != 0 { for c in m.id.utf8 { h = (h ^ UInt64(c)) &* 1099511628211 } }
                let index = seed > 0 ? Int((h >> 16) % UInt64(n)) : min(n-1, n/4)
                all.append(Hit(record,number:index,score:seed != 0 ? Float(h % 1000003) : -Float(rank)))
            } else if !endScores.isEmpty {
                if let h = transition(record,offset:row,first:scores,last:endScores,gap:max(0.5,request.maximumGap)) { all.append(h) }
            } else {
                var best = 0
                for k in 1..<n where scores[row+k] > scores[row+best] { best = k }
                var more = [Int]()
                if n > 2 {
                    let separation = min(5.5,max(0.72,m.duration*0.055))
                    let top = scores[row+best]
                    let neighbors = (0..<n).filter { $0 != best && scores[row+$0] >= top-1.3 }
                        .sorted { scores[row+$0] > scores[row+$1] }
                    for k in neighbors where abs(record.times[k]-record.times[best]) > separation {
                        if more.allSatisfy({ abs(record.times[$0]-record.times[k]) > separation }) { more.append(k) }
                        if more.count == 4 { break }
                    }
                }
                all.append(Hit(record,number:best,score:scores[row+best],others:more))
            }
            if all.count>before && !anchors.isEmpty {
                if clues[m.id]==nil {clues[m.id] = ([m.name,m.title]+m.tags).joined(separator:" ").lookupKey}
                if let evidence=clues[m.id],anchors.contains(where:{evidence.contains($0)}) {
                    all[before].score += 1.45
                }
            }
        }
        all.sort { $0.score == $1.score ? $0.media.added > $1.media.added : $0.score > $1.score }
        if request.spread && request.mode != .words {
            var counts = [String:Int](), deferred = [Hit](), primary = [Hit]()
            for h in all {
                let k = h.media.series
                counts[k,default:0] += 1
                if counts[k,default:0] <= (scores.isEmpty ? 1 : 2) { primary.append(h) } else { deferred.append(h) }
            }
            // Diversity only affects the first screenfuls. Never hide other files in a series.
            let first = min(32,primary.count)
            all = Array(primary.prefix(first)) + (Array(primary.dropFirst(first)) + deferred).sorted { $0.score > $1.score }
        }
        if !scores.isEmpty {
            return Array(all.prefix(180))
        }
        return all
    }
}
extension Hit {
    // Ranked queries retain the same shortlist when the user changes order.
    static func arrange(_ found:[Hit],by key:String?,ratings:[String:Int]? = nil)->[Hit] {
        switch key {
        case "new": return found.sorted { $0.media.added > $1.media.added }
        case "old": return found.sorted { $0.media.added < $1.media.added }
        case "name": return found.sorted { $0.media.title.localizedStandardCompare($1.media.title) == .orderedAscending }
        case "pixels": return found.sorted { Double($0.media.width)*Double($0.media.height) > Double($1.media.width)*Double($1.media.height) }
        case "rating": return found.sorted { (ratings?[$0.media.sourceID] ?? $0.media.stars ?? 0) > (ratings?[$1.media.sourceID] ?? $1.media.stars ?? 0) }
        case "long": return found.sorted { $0.media.duration > $1.media.duration }
        case "short": return found.sorted { $0.media.duration < $1.media.duration }
        default: return found
        }
    }
}
