import Foundation
import CryptoKit
import AVFoundation

struct ProgramError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }

    // Render a compact display label without changing the source or the file name.
    var labelText: String {
        let skip = CharacterSet(charactersIn: String(String.UnicodeScalarView(
            [183, 8226, 12539, 8231, 8729, 8901].compactMap { UnicodeScalar($0) }
        )))
        return components(separatedBy: skip).joined(separator: " ")
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmed
    }

    var lookupKey: String {
        folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: Locale(identifier: "zh_CN"))
            .lowercased().replacingOccurrences(of: #"\s+"#, with: "", options: .regularExpression)
    }

    var digest: String {
        SHA256.hash(data: Data(utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
    }
}

struct Home {
    let root: URL
    let models: URL
    private let readCatalog: URL?
    var catalog: URL { readCatalog ?? root.appendingPathComponent("Frames-1.sqlite") }
    var collection: URL { root.appendingPathComponent("Boards.json") }
    var folders: URL { root.appendingPathComponent("Sources.json") }
    var preferences: URL { root.appendingPathComponent("Preferences.json") }
    var work: URL { root.appendingPathComponent("Transfer.noindex", isDirectory: true) }

    init(root: URL? = nil, models: URL? = nil, readCatalog: URL? = nil) {
        self.readCatalog = readCatalog
        let support = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
        let legacy = support.appendingPathComponent("Jiejing",isDirectory:true)
        let base = support.appendingPathComponent("Reelmap",isDirectory:true)
        let existing = FileManager.default.fileExists(atPath:legacy.appendingPathComponent("Frames-1.sqlite").path)
        self.root = root ?? (existing && !FileManager.default.fileExists(atPath:base.appendingPathComponent("Frames-1.sqlite").path) ? legacy : base)
        self.models = models ?? (Bundle.main.resourceURL ?? Bundle.main.bundleURL).appendingPathComponent("Models")
    }

    func prepare() throws {
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    }

    func sourcePaths() throws -> [String] {
        if FileManager.default.fileExists(atPath: folders.path) {
            return try JSONDecoder().decode([String].self, from: Data(contentsOf: folders))
        }
        return []
    }

    func save<T: Encodable>(_ object: T, at url: URL) throws {
        try prepare()
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        try encoder.encode(object).write(to: url, options: .atomic)
    }
}

struct Media: Codable, Hashable, Identifiable {
    var id: String
    let root: String
    let path: String
    let name: String
    var title: String
    var author: String
    var annotation: String
    var tags: [String]
    var link: String
    var stamp: String
    var added: Double
    var width: Int
    var height: Int
    var duration: Double
    var video: Bool
    var fps: Double = 0
    var playbackPath:String? = nil
    var folderIDs: [String]? = nil
    var labels: [String]? = nil
    var stars: Int? = nil
    var palette:[EagleSwatch]? = nil
    var markers:[EagleMarker]? = nil
    var page: Int? = nil
    var pageCount: Int? = nil
    var sourceID:String {page == nil ? id : String(id.prefix(while:{$0 != "~"}))}

    var file: URL { URL(fileURLWithPath: path) }
    var eagleID: String? { root.lowercased().hasSuffix(".library") ? sourceID : nil }
    var aspect: Double { width > 0 && height > 0 ? Double(width) / Double(height) : 1 }
    var extentLabel: String {
        if let page,let pageCount {return "PDF   第 \(page) / \(pageCount) 页"}
        if file.pathExtension.lowercased() == "svg" {return "SVG"}
        return width > 0 && height > 0 ? "\(width) × \(height)" : "" }
    var series: String {
        if page != nil {return sourceID}
        guard !link.isEmpty else { return id }
        if link.contains("xiaohongshu.com/") {
            return String(link.prefix(while: { $0 != "?" && $0 != "#" }))
        }
        return link
    }

    var searchable: String { ([title, name, author] + tags + [annotation]).joined(separator: "\n").lookupKey }
    var frameStep: Double { fps >= 1 && fps <= 240 ? 1.0 / fps : 1.0 / 30 }
    func limit(_ seconds: Double) -> Double {
        guard video, seconds.isFinite, duration.isFinite, duration > 0 else { return 0 }
        return min(max(seconds, 0), max(duration - min(0.001, frameStep / 3), 0))
    }
    func available() -> Bool { Self.signature(file) == stamp }

    static let images: Set<String> = ["jpg","jpeg","png","heif","heic","webp","tiff","tif","avif","bmp","gif"]
    static let movies: Set<String> = ["mp4","mov","m4v","mpg","mpe","mpeg","3gp"]
    static func supports(_ ext: String) -> Bool { images.contains(ext) || movies.contains(ext) || ext == "pdf" || ext == "svg" }

    static func signature(_ url: URL) -> String? {
        guard let values = try? url.resourceValues(forKeys: [.isSymbolicLinkKey, .isRegularFileKey, .fileSizeKey, .contentModificationDateKey]),
              values.isSymbolicLink != true, values.isRegularFile == true, let bytes = values.fileSize, bytes > 0,
              let updated = values.contentModificationDate else { return nil }
        return "\(bytes)-\(Int64(updated.timeIntervalSince1970 * 1000000))"
    }

    static func safeWebLink(_ raw: String) -> String {
        guard let url = URL(string: raw.trimmed), let scheme = url.scheme?.lowercased(),
              ["https","http"].contains(scheme), url.user == nil, url.password == nil,
              let host = url.host, !host.isEmpty else { return "" }
        if host == "www.xiaohongshu.com" || host == "xiaohongshu.com" {
            // Local links are exported without account-specific sharing parameters.
            if let id = url.path.split(separator: "/").last, id.range(of: #"^[0-9a-fA-F]{24}$"#, options: .regularExpression) != nil {
                return "https://www.xiaohongshu.com/explore/" + id
            }
        }
        return url.absoluteString
    }

    // Keep a public video identifier but omit tracking, credentials and fragments in exports.
    static func creditLink(_ raw: String) -> String {
        let safe = safeWebLink(raw)
        guard !safe.isEmpty, var url = URLComponents(string:safe) else { return "" }
        let host = (url.host ?? "").lowercased()
        let youtube = ["youtube.com","www.youtube.com","m.youtube.com","music.youtube.com"].contains(host)
        let video = youtube && url.path == "/watch" ? url.queryItems?.first(where:{$0.name=="v"})?.value : nil
        url.query = nil
        url.fragment = nil
        if let id = video, id.range(of:#"^[A-Za-z0-9_-]{11}$"#,options:.regularExpression) != nil {
            url.queryItems = [URLQueryItem(name:"v",value:id)]
        }
        return url.string ?? ""
    }

    static func local(_ file: URL, root: String) -> Media? {
        let ext = file.pathExtension.lowercased()
        guard supports(ext), let stamp = signature(file) else { return nil }
        let name = file.deletingPathExtension().lastPathComponent
        let added = (try? file.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate?.timeIntervalSince1970 ?? 0
        return Media(id: "file-" + file.standardizedFileURL.path.digest, root: root, path: file.path, name: name,
                     title: name.labelText, author: "", annotation: "", tags: [], link: "", stamp: stamp,
                     added: added, width: 0, height: 0, duration: 0, video: movies.contains(ext))
    }
}

struct Issue: Codable, Hashable {
    let title: String
    let reason: String
    let path: String
    init(_ title: String, _ reason: String, _ path: String = "") {
        self.title = title.labelText
        self.reason = reason
        self.path = path
    }
}

struct EagleSwatch:Codable,Hashable {
    let color:[Int]
    let ratio:Double
}
struct EagleMarker:Codable,Hashable {
    var annotation:String?
    var duration:Double?
}
struct Shelf: Codable {
    let id: String
    let name: String
    let parent: String
    let path: String
}
struct Inventory {
    var shelves = [Shelf]()
    var media = [Media]()
    var issues = [Issue]()
    var unavailable = Set<String>()
    var ignored = 0
    var locked = 0
    var totalVideos: Int { media.reduce(0) { $0 + ($1.video ? 1 : 0) } }
}

enum CatalogReader {
    private struct Library: Decodable {
        struct Folder: Decodable { var id: String; var name: String; var password: String?; var children: [Folder]? }
        var folders: [Folder]
    }
    private struct PaletteFields:Decodable { var palettes:[EagleSwatch]? }
    private struct MarkerFields:Decodable { var comments:[EagleMarker]? }
    private struct Record: Decodable {
        let id, name, ext: String
        var folders: [String]?
        var tags: [String]?
        var annotation: String?
        var url: String?
        var isDeleted: Bool?
        var star: Int?
        var modificationTime: Double?
        var importedAt: Double?
        var isLocked:Bool?
        var width, height: Int?
        var duration: Double?
    }

    static func scan(_ roots: [String],known:[String:RecordHeader] = [:]) -> Inventory {
        var result = Inventory()
        let fm = FileManager.default
        var seenPaths = Set<String>()
        var ids = Set<String>()
        func append(_ media: Media) {
            guard seenPaths.insert(media.path).inserted else { return }
            guard ids.insert(media.id).inserted else {
                result.issues.append(Issue(media.title, "与另一份素材的编号相同", media.path))
                return
            }
            if media.file.pathExtension.lowercased() == "pdf" {
                do { result.media += try Paper.pages(in:media) }
                catch {result.issues.append(Issue(media.title,error.localizedDescription,media.path))}
            } else {result.media.append(media)}
        }
        for root in roots {
            let url = URL(fileURLWithPath: root).standardizedFileURL
            do {
                let attrs = try url.resourceValues(forKeys: [.isDirectoryKey,.isSymbolicLinkKey])
                guard attrs.isSymbolicLink != true else { throw ProgramError("请选原文件夹") }
                if url.pathExtension.lowercased() == "library" {
                    var items = [Media]()
                    try readEagle(url,known:known, result: &result) { items.append($0) }
                    items.forEach(append)
                } else if attrs.isDirectory == true {
                    let skip: Set<String> = ["node_modules", "DerivedData", "build", "vendor", "Caches", "Pods", "target"]
                    let keys: [URLResourceKey] = [.isDirectoryKey, .isSymbolicLinkKey, .isRegularFileKey]
                    guard fm.isReadableFile(atPath: url.path), let files = fm.enumerator(at: url, includingPropertiesForKeys: keys,
                        options: [.skipsHiddenFiles,.skipsPackageDescendants]) else { throw ProgramError("无法读取文件夹") }
                    while let file = files.nextObject() as? URL {
                        guard let values = try? file.resourceValues(forKeys: Set(keys)), values.isSymbolicLink != true else { continue }
                        if values.isDirectory == true {
                            if skip.contains(file.lastPathComponent) || file.pathExtension.lowercased() == "library" {
                                files.skipDescendants()
                            }
                        } else if values.isRegularFile == true, let m = Media.local(file, root: root) {
                            append(m)
                        }
                    }
                } else if let m = Media.local(url, root: root) {
                    append(m)
                } else { throw ProgramError("无法读取这份文件") }
            } catch {
                result.unavailable.insert(root)
                result.issues.append(Issue(url.lastPathComponent, "无法读取，请确认原件位置和访问权限", root))
            }
        }
        result.media.sort { $0.added == $1.added ? $0.id < $1.id : $0.added > $1.added }
        return result
    }

    private final class Segment: @unchecked Sendable {
        // A segment is owned by one worker until concurrentPerform returns.
        var entries = [Media]()
        var issues = [Issue]()
        var locked = 0
        var ignored = 0
    }
    private static func readEagle(_ root: URL,known:[String:RecordHeader],result: inout Inventory, add: (Media) -> Void) throws {
        let fm = FileManager.default
        let dec = JSONDecoder()
        let lib = try dec.decode(Library.self, from: Data(contentsOf: root.appendingPathComponent("metadata.json")))
        var locked = Set<String>(), names = [String:String]()
        func visit(_ folders: [Library.Folder], parentLocked: Bool, parent:String = "", path:[String] = []) {
            for f in folders {
                let hidden = parentLocked || !(f.password ?? "").isEmpty
                if hidden { locked.insert(f.id) }
                let name = f.name.labelText
                let components = path + [name]
                if !hidden {
                    names[f.id] = name
                    result.shelves.append(Shelf(id:f.id,name:name,parent:parent,path:components.joined(separator:" / ")))
                }
                visit(f.children ?? [],parentLocked:hidden,parent:f.id,path:components)
            }
        }
        visit(lib.folders, parentLocked: false)
        let dir = root.appendingPathComponent("images", isDirectory: true)
        guard try dir.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true else { throw ProgramError("资源库路径无效") }
        let entries = try fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.isDirectoryKey,.isSymbolicLinkKey], options: [.skipsHiddenFiles])
        let workers = min(4,max(1,entries.count/200))
        let locals = (0..<workers).map{ _ in Segment() }
        let protected = locked,labels = names
        DispatchQueue.concurrentPerform(iterations:workers) { lane in
            let result = locals[lane],dec = JSONDecoder()
            let lower = lane*entries.count/workers,upper = (lane+1)*entries.count/workers
            for entry in entries[lower..<upper] where entry.pathExtension == "info" {
              autoreleasepool {
                let meta = entry.appendingPathComponent("metadata.json")
                guard let v = try? entry.resourceValues(forKeys: [.isDirectoryKey,.isSymbolicLinkKey]), v.isDirectory == true,
                      v.isSymbolicLink != true, (try? meta.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false,
                      let data = try? Data(contentsOf: meta), let info = try? dec.decode(Record.self, from: data),
                      info.id == entry.deletingPathExtension().lastPathComponent,
                      info.id.range(of: #"^[a-zA-Z0-9_-]{1,100}$"#, options: .regularExpression) != nil else {
                    result.issues.append(Issue(entry.lastPathComponent, "无法读取素材记录", entry.path))
                    return
                }
                if info.isDeleted == true || info.isLocked == true { return }
                let folders = info.folders ?? []
                if !protected.isDisjoint(with: folders) || folders.contains(where:{labels[$0] == nil}) { result.locked += 1; return }
                let ext = info.ext.lowercased()
                guard Media.supports(ext) else { result.ignored += 1; return }
                let cleaner = info.name.replacingOccurrences(of: #"(?i)_[a-f0-9]{24}_[0-9]{1,4}$"#, with: "", options: .regularExpression).labelText
                let title = cleaner.isEmpty ? info.id : cleaner
                // Never construct a file path from editable names or URLs.
                // Reuse a path only inside its validated directory, with the
                // same displayed name and an unchanged regular file. Never
                // skip reading live privacy flags, tags or folder membership.
                let previous = (known[info.id] ?? known[info.id+"~1"])?.asset
                let candidates:[URL]
                if let previous,previous.root == root.path, previous.name == info.name,
                   previous.file.deletingLastPathComponent().path == entry.path,
                   previous.file.deletingPathExtension().lastPathComponent == info.name,
                   previous.file.pathExtension.lowercased() == ext, previous.available() {
                    candidates = [previous.file]
                } else {
                  candidates = (try? fm.contentsOfDirectory(at: entry, includingPropertiesForKeys: [.isRegularFileKey,.fileSizeKey,.contentModificationDateKey,.isSymbolicLinkKey], options: [.skipsHiddenFiles]))?.filter {
                    $0.pathExtension.lowercased() == ext && !$0.deletingPathExtension().lastPathComponent.hasSuffix("_thumbnail")
                  } ?? []
                }
                guard let file = candidates.first(where: { $0.deletingPathExtension().lastPathComponent == info.name }) ?? (candidates.count == 1 ? candidates[0] : nil),
                      let signature = Media.signature(file) else {
                    result.issues.append(Issue(title, candidates.count > 1 ? "有多份同格式的文件，无法确认原件" : "找不到原件", entry.path))
                    return
                }
                let note = String((info.annotation ?? "").prefix(12000))
                let author = note.split(whereSeparator: \.isNewline).prefix(12).first {
                    $0.hasPrefix("作者：") || $0.hasPrefix("作者:")
                }.map { String($0.dropFirst(3)).labelText } ?? ""
                let tags = (info.tags ?? []) + folders.compactMap { labels[$0] }
                let item = Media(id: info.id, root: root.path, path: file.path, name: info.name, title: title, author: author,
                                 annotation: note, tags: tags, link: Media.safeWebLink(info.url ?? ""), stamp: signature,
                                 added: (info.importedAt ?? info.modificationTime ?? 0) / 1000, width: info.width ?? 0, height: info.height ?? 0,
                                 duration: info.duration ?? 0, video: Media.movies.contains(ext),
                                 folderIDs:folders,labels:info.tags ?? [],stars:info.star)
                var enriched=item
                if let extra=try? dec.decode(PaletteFields.self,from:data) {
                    enriched.palette=extra.palettes?.filter{$0.color.count==3 && $0.color.allSatisfy{(0...255).contains($0)}}.prefix(16).map{$0}
                }
                if let comments=try? dec.decode(MarkerFields.self,from:data).comments,!comments.isEmpty {
                    enriched.markers=comments
                    enriched.annotation += "\n" + String(comments.compactMap(\.annotation).joined(separator:"\n").prefix(12000))
                }
                result.entries.append(enriched)
              }
            }
        }
        for part in locals {
            result.locked += part.locked
            result.ignored += part.ignored
            result.issues += part.issues
            part.entries.forEach(add)
        }
    }
}

extension Double {
    var cmTime: CMTime { CMTime(seconds: self.isFinite ? max(0,self) : 0, preferredTimescale: 600000) }
    func clock(_ decimals: Int = 1) -> String {
        let digits = min(3,max(0,decimals))
        let base = [1,10,100,1000][digits]
        let value = Int((min(100000000,max(0,isFinite ? self : 0)) * Double(base)).rounded())
        let sec = value / base
        let field = sec >= 3600 ? String(format: "%d:%02d:%02d", sec / 3600, sec / 60 % 60, sec % 60)
                               : String(format: "%02d:%02d", sec / 60, sec % 60)
        return digits == 0 ? field : field + "." + String(format:"%0*d",digits,value % base)
    }
}
