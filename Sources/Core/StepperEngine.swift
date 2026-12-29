import AVFoundation

actor StepperEngine {
    private var id = ""
    private var track: AVAssetTrack?
    private var asset: AVURLAsset?

    func time(_ media: Media, from t:Double, step:Int) async -> Double {
        let defaultValue = media.limit(t + Double(step)*media.frameStep)
        let key = media.id+media.stamp
        if id != key {
            let source = AVURLAsset(url:media.playbackFile)
            let read = try? await source.loadTracks(withMediaType:.video).first
            guard !Task.isCancelled else { return defaultValue }
            asset = source
            track = read
            id = key
        }
        guard let cursor = track?.makeSampleCursor(presentationTimeStamp:(t+0.00001).cmTime) else { return defaultValue }
        _ = cursor.stepInPresentationOrder(byCount:Int64(step))
        let time = cursor.presentationTimeStamp.seconds
        guard time.isFinite else { return defaultValue }
        return media.limit(time)
    }
}
