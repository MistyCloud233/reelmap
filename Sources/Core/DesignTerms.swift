import Foundation

// Small art direction and publishing glossary. These short phrases can lose
// their object when translated in isolation. The alternate queries apply to
// all items, without any knowledge of a file, tag, ID or timecode.
struct DesignCue: Codable, Hashable {
    let prompt: String
    let anchors: [String]
    let visual: String
}
enum DesignTerms {
    private static let terms:[String:String] = {
        let groups:[([String],String)] = [
            (["建筑平面图","平面图","平面布置图","楼层平面图","户型图","建筑平面"],"architectural floor plan drawing"),
            (["剖面图","剖面","建筑剖面图","建筑剖面"],"architectural section drawing"),
            (["立面图","建筑立面图","建筑立面"],"architectural elevation drawing"),
            (["轴测图","建筑轴测","建筑轴测图"],"axonometric drawing of a building"),
            (["爆炸图","分解轴测图","爆炸轴测图"],"exploded axonometric view"),
            (["总平图","总平面图","场地总平面图"],"architectural site plan"),
            (["建筑模型","建筑模型照片"],"photograph of an architectural scale model"),
            (["书衣","书封","书籍封面","书的封面","书封面","书的封皮"],"book cover"),
            (["翻开的一本书","翻开的书","打开的书","打开的书页","展开的书","摊开的书","摊开的一本书","摊开的书本","翻开的书页","打开的书本"],"open book"),
            (["书合着","一本合着的书","合上的书","闭合的书","合上的书本","合起来的书"],"closed book"),
            (["跨页","书的内页","书籍内页","跨页排版","杂志跨页"],"two page editorial spread"),
            (["书籍装帧","装帧设计","书籍装帧设计"],"book design and binding"),
            (["折页","折页设计","折叠画册"],"folded brochure"),
            (["活页装订","活页本"],"loose leaf ring binder"),
            (["手绘分镜","分镜手稿","手绘分镜图"],"hand drawn storyboard panels"),
            (["手在翻书","手指翻页","用手翻书","手在翻页","手翻书","手翻页","翻书的手","一双手在翻书"],"hands turning the pages of a book"),
            (["翻书","翻页","书在翻页","书本翻页"],"turning the pages of a book"),
            (["文字动效","动态文字","字体动效","动态字体"],"kinetic typography"),
            (["满版","满版图片","满版照片"],"full bleed photo layout"),
            (["留白","大面积留白","留白很多"],"minimal layout with generous negative space"),
            (["导视","导视设计","导向系统"],"environmental wayfinding signage"),
            (["俯拍","俯视镜头","垂直俯拍"],"directly overhead view"),
            (["逆光人像","逆光下的人","人站在逆光里"],"silhouette of a person against the light"),
            (["微距","微距镜头"],"macro photograph"),
            (["大特写","局部特写"],"extreme close up")
        ]
        var words=[String:String]()
        for (names,prompt) in groups {for name in names {words[name]=prompt}}
        return words
    }()
    static func expanded(_ raw:String) -> String? {
        let term=raw.lookupKey
        if let direct=terms[term] {return direct}
        if term.hasPrefix("黑白") || term.hasPrefix("手绘") {
            let rest=String(term.dropFirst(2)).trimmingCharacters(in:CharacterSet(charactersIn:"的"))
            if let prompt=terms[rest] {
                return (term.hasPrefix("黑白") ? "black and white ":"hand drawn ")+prompt
            }
        }
        return nil
    }
}
