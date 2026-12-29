import Foundation
import Darwin

// The Eagle process and the studio share the catalog. Advisory locks vanish
// if either process quits, including an interruption during indexing.
final class LocalAccess: @unchecked Sendable {
    private let fd:Int32
    enum Area:String { case catalog = "Index", boards = "Boards" }
    init(_ home:Home,_ area:Area) throws {
        try home.prepare()
        let url = home.root.appendingPathComponent(area.rawValue+".lock")
        let handle = Darwin.open(url.path,O_CREAT | O_RDWR | O_CLOEXEC | O_NOFOLLOW,0o600)
        guard handle >= 0 else {throw ProgramError("Reelmap 的数据目录暂时不可写")}
        guard flock(handle,LOCK_EX | LOCK_NB) == 0 else {
            Darwin.close(handle)
            throw ProgramError(area == .catalog ? "另一个窗口正在更新素材库，完成后请再刷新" : "另一个窗口正在保存画面，请稍后再试")
        }
        fd = handle
    }
    deinit { _ = flock(fd,LOCK_UN); Darwin.close(fd) }
}

extension BoardBook {
    static func insert(_ clip:Clipping,into home:Home) throws -> (String,Bool) {
        let guardFile = try LocalAccess(home,.boards)
        defer {withExtendedLifetime(guardFile){}}
        var original = try BoardBook.load(home)
        let before = original
        original.active.add(clip)
        if before != original {try original.save(home)}
        return (original.active.title,original != before)
    }
    func commit(over previous:BoardBook,to home:Home) throws {
        let guardFile = try LocalAccess(home,.boards)
        defer {withExtendedLifetime(guardFile){}}
        if FileManager.default.fileExists(atPath:home.collection.path),try BoardBook.load(home) != previous {
            throw ProgramError("已保存的画面有变动，请重新载入。")
        }
        try save(home)
    }
}

struct FailureRecord:Codable,Equatable {
    var stamp:String
    var issue:Issue
}
extension Home {
    private var failedSources:URL {root.appendingPathComponent("Unreadable.json")}
    func knownFailures() throws -> [String:FailureRecord] {
        guard FileManager.default.fileExists(atPath:failedSources.path) else {return [:]}
        return try JSONDecoder().decode([String:FailureRecord].self,from:Data(contentsOf:failedSources))
    }
    func trackFailures(_ failures:[Issue],attempts:[Media],keep:[Media],canceled:Bool) throws {
        guard !canceled else {return}
        let previous = (try? knownFailures()) ?? [:]
        let valid = Set(keep.map(\.id))
        var next = previous.filter {valid.contains($0.key)}
        let byPath = Dictionary(grouping:failures,by:\.path)
        for item in attempts {
            if let issue = byPath[item.path]?.first(where:{$0.title == item.title}) ?? byPath[item.path]?.first {
                next[item.id] = FailureRecord(stamp:item.stamp,issue:issue)
            } else {next[item.id] = nil}
        }
        if previous != next {try save(next,at:failedSources)}
    }
}
