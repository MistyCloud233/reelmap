import Foundation

// The 4x4x4 palette stores sqrt(probability). Estimate the area of requested
// colors without decoding 80,000 images at query time. These hints are soft:
// the area is evidence for a background or small accent, not a text detector.
struct PaletteHint {
    enum Ink: String,CaseIterable {
        case white="白",black="黑",grey="灰",red="红",orange="橙",yellow="黄",green="绿",cyan="青",blue="蓝",violet="紫",pink="粉"
        var name:String {
            switch self {
            case .white:return "white"
            case .black:return "black"
            case .grey:return "gray"
            case .red:return "red"
            case .orange:return "orange"
            case .yellow:return "yellow"
            case .green:return "green"
            case .cyan:return "cyan"
            case .blue:return "blue"
            case .violet:return "purple"
            case .pink:return "pink"
            }
        }
        // Weights are evaluated only for the 64 histogram bins.
        func affinity(_ index:Int) -> Float {
            let r=Float(index/16)/3, g=Float((index/4)%4)/3, b=Float(index%4)/3
            let hi=max(r,g,b), lo=min(r,g,b), chroma=hi-lo
            switch self {
            case .white: return lo>0.9 ? 1 : lo>0.6 ? (chroma<0.1 ? 0.65:0.29):0
            case .black: return hi<0.1 ? 1 : hi<0.4 ? (chroma<0.1 ? 0.5:0.26):0
            case .grey: return chroma<0.1 && hi>0.2 && hi<0.8 ? 1:0
            default: break
            }
            guard chroma>0.20 else {return 0}
            var angle:Float
            if r==hi {angle=(g-b)/chroma}
            else if g==hi {angle=2+(b-r)/chroma}
            else {angle=4+(r-g)/chroma}
            if angle<0 {angle+=6}
            let center:Float, width:Float
            switch self {
            case .red: center=0; width=0.62
            case .orange:center=0.48; width=0.50
            case .yellow:center=0.97; width=0.53
            case .green:center=2; width=0.95
            case .cyan:center=2.92; width=0.67
            case .blue:center=3.9; width=0.9
            case .violet:center=4.87; width=0.76
            case .pink:center=5.48; width=0.75
            default:return 0
            }
            let distance=min(abs(angle-center),6-abs(angle-center))
            let value=max(0,1-distance/width)
            if self == .pink {return value*min(1,hi+lo-0.2)}
            return value*min(1,max(0,hi*1.25))*min(1,chroma*2)
        }
    }
    private struct Bin {
        let i:Int
        let bg:Float
        let fg:Float
    }
    private let bins:[Bin]
    let background:Ink?
    let foreground:Ink?

    init?(_ text:String) {
        let words=text.lowercased()
        let detailed=words.filter{!$0.isWhitespace}
        func detect(_ markers:[String],english:[String]) -> Ink? {
            for ink in Ink.allCases {
                let name=ink.rawValue
                if markers.contains(where:{ detailed.contains(name+$0) || detailed.contains(name+"色"+$0) || detailed.contains(name+"色的"+$0) }) ||
                    english.contains(where:{words.contains(ink.name+" "+$0)}) {return ink}
            }
            return nil
        }
        // Negated colors need a richer language model. Avoid reversing their meaning.
        if ["不要","没有","不是","去掉","避免","不带","不含","排除","without "," not "].contains(where:words.contains) {return nil}
        var base=detect(["底","背景","作为背景","为底","作底"],english:["background","backdrop","canvas"])
        if base==nil {base=Ink.allCases.first{ink in ["底色是","背景是","背景为","底色为"].contains{detailed.contains($0+ink.rawValue)}}}
        var accent=detect(["字","大字","小字","文字","标题","标志","图案","标识","图标","线条","logo","印刷"],english:["type","text","letters","lettering","title","logo","lines"])
        if accent==base {accent=nil}
        guard base != nil || accent != nil else {return nil}
        background=base;foreground=accent
        bins=(0..<Feature.palette).compactMap { k in
            let a=base?.affinity(k) ?? 0,b=accent?.affinity(k) ?? 0
            if a<=0 && b<=0 {return nil}
            return Bin(i:Feature.colorRange.lowerBound+k,bg:a,fg:b)
        }
    }
    func apply(_ scores:inout [Float],to matrix:[Float]) {
        guard matrix.count==scores.count*Feature.full else {return}
        let hasBase=background != nil, hasAccent=foreground != nil
        for i in scores.indices {
            var base:Float=0, accent:Float=0
            let start=i*Feature.full
            for bin in bins {
                let val=matrix[start+bin.i], mass=val*val
                base += mass*bin.bg
                accent += mass*bin.fg
            }
            var adjustment:Float=0
            if hasBase {
                adjustment += 2.85*min(1,sqrt(max(0,base)/0.63))-1.68
                if hasAccent && accent>base {adjustment -= min(1.3,(accent-base)*2.1)}
            }
            if hasAccent {
                // A little color can represent fine type, especially after downsampling.
                let coverage = min(1,sqrt(max(0,accent)/0.038))
                adjustment += 1.58*coverage-0.84
                if accent>0.40 {adjustment-=min(1.2,(accent-0.40)*2.2)}
            }
            scores[i] += adjustment
        }
    }
}
