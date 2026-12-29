import Foundation
import AVFoundation

extension Media {
    var playbackFile:URL {
        guard video,let path = playbackPath else {return file}
        let url = URL(fileURLWithPath:path)
        guard url.deletingLastPathComponent().lastPathComponent == "Transfer.noindex",
              url.lastPathComponent == (id+stamp).digest+".mp4" else {return file}
        return url
    }
    var playbackAvailable:Bool {
        playbackPath == nil || Self.signature(playbackFile) != nil
    }
}

// An HEVC file tagged hev1 can contain complete samples but be refused by
// AVFoundation. A local remux keeps the source untouched and preserves PTS.
enum Compatibility {
    static func playback(_ original:Media,home:Home) async throws -> Media {
        guard original.video,original.file.pathExtension.lowercased()=="mp4" else {return original}
        let asset = AVURLAsset(url:original.file)
        if (try? await asset.load(.isPlayable)) == true {return original}
        guard let track = try? await asset.loadTracks(withMediaType:.video).first,
              let descriptions = try? await track.load(.formatDescriptions),
              descriptions.contains(where:{ CMFormatDescriptionGetMediaSubType($0) == 0x68657631 }) else {return original}
        let fm = FileManager.default
        try fm.createDirectory(at:home.work,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        let file = home.work.appendingPathComponent((original.id+original.stamp).digest+".mp4")
        var copy = original
        copy.playbackPath = file.path
        if copy.playbackAvailable {return copy}
        guard let executable = ["/opt/homebrew/bin/ffmpeg","/usr/local/bin/ffmpeg"].first(where:{fm.isExecutableFile(atPath:$0)}) else {
            throw ProgramError("这段 HEVC 视频需要本机 FFmpeg 转封装")
        }
        let temp = home.work.appendingPathComponent(UUID().uuidString+".part.mp4")
        defer {try? fm.removeItem(at:temp)}
        let task = Process()
        task.executableURL = URL(fileURLWithPath:executable)
        task.arguments = ["-v","error","-nostdin","-protocol_whitelist","file","-i",original.path,
                          "-map","0:v:0","-map","0:a:0?","-c","copy","-tag:v","hvc1","-map_metadata","-1",
                          "-movflags","+faststart","-n",temp.path]
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try Task.checkCancellation()
        try task.run()
        try await withTaskCancellationHandler {
            while task.isRunning {try await Task.sleep(for:.milliseconds(70))}
        } onCancel: {if task.isRunning {task.terminate()}}
        guard task.terminationStatus == 0,original.available(),Media.signature(temp) != nil else {throw ProgramError("无法读取 HEVC 视频")}
        let result = AVURLAsset(url:temp)
        let duration = try await result.load(.duration).seconds
        let before = try await asset.load(.duration).seconds
        guard try await result.load(.isPlayable),abs(duration-before)<0.1 else {throw ProgramError("无法保留视频的原始时间")}
        try fm.moveItem(at:temp,to:file)
        return copy
    }
}
