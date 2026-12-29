import Foundation
import Translation

// Query expansion stays on this Mac. Only use a language pair that is
// already installed. Do not request language downloads from an Eagle process.
actor Wording {
    private var cache = [String:String]()
    private var offlinePair:AnyObject?
    private var unavailable = false
    func english(_ raw:String) async -> String? {
        if let technical=DesignTerms.expanded(raw) {return technical}
        guard #available(macOS 26,*), !unavailable, !Task.isCancelled,
              raw.count>=2,raw.count<=120,
              raw.unicodeScalars.contains(where:{(0x3400...0x9FFF).contains(Int($0.value))}) else {return nil}
        if let saved = cache[raw] {return saved}
        let translator:TranslationSession
        if let stored = offlinePair as? TranslationSession {translator=stored}
        else {
            let zh=Locale.Language(identifier:"zh-Hans"), en=Locale.Language(identifier:"en")
            if #available(macOS 26.4,*) {
                let languages=LanguageAvailability(preferredStrategy:.lowLatency)
                guard await languages.status(from:zh,to:en) == .installed else {unavailable=true;return nil}
                translator=TranslationSession(installedSource:zh,target:en,preferredStrategy:.lowLatency)
            } else {
                guard await LanguageAvailability().status(from:zh,to:en) == .installed else {unavailable=true;return nil}
                translator=TranslationSession(installedSource:zh,target:en)
            }
            guard !translator.canRequestDownloads,await translator.isReady else {return nil}
            offlinePair=translator
        }
        guard !Task.isCancelled,let response = try? await translator.translate(raw) else {return nil}
        var result=response.targetText.lowercased().trimmingCharacters(in:.whitespacesAndNewlines.union(CharacterSet(charactersIn:".")))
        guard !result.isEmpty,result != raw,result.contains(where:{$0.isASCII && $0.isLetter}) else {return nil}
        if raw.contains("留白") {
            result=result.replacingOccurrences(of:"a lot of blanks",with:"generous negative space")
                .replacingOccurrences(of:"a lot of white space",with:"generous negative space")
        }
        if raw.contains("平面图") && !result.contains("floor plan") {
            result += ", architectural floor plan drawing"
        }
        if raw.contains("书页") && !result.contains("book") {result += " of a book"}
        if cache.count>=96 {cache.removeAll(keepingCapacity:true)}
        cache[raw]=result
        return result
    }
}
