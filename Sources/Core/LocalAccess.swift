import Foundation
import Darwin

// Keep overlapping index updates out of the same catalog. The lock is
// released even if the plugin quits during indexing.
final class LocalAccess: @unchecked Sendable {
    private let fd:Int32
    init(_ home:Home) throws {
        try home.prepare()
        let url = home.root.appendingPathComponent("Index.lock")
        let handle = Darwin.open(url.path,O_CREAT | O_RDWR | O_CLOEXEC | O_NOFOLLOW,0o600)
        guard handle >= 0 else {throw ProgramError("Reelmap 的数据目录暂时不可写")}
        guard flock(handle,LOCK_EX | LOCK_NB) == 0 else {
            Darwin.close(handle)
            throw ProgramError("另一个窗口正在更新素材库，完成后请再刷新")
        }
        fd = handle
    }
    deinit { _ = flock(fd,LOCK_UN); Darwin.close(fd) }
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
