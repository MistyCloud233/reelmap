import Foundation
import CoreText
import CoreGraphics
import UniformTypeIdentifiers

extension String {
    var fileLabel: String {
        let parts = components(separatedBy:CharacterSet(charactersIn:"/:\\?*\"<>|").union(.controlCharacters))
        let joined = parts.joined(separator:" ").trimmingCharacters(in:CharacterSet(charactersIn:". ").union(.whitespacesAndNewlines))
        return joined.isEmpty ? "Reelmap" : String(joined.prefix(54))
    }
}

extension ContactSheet {
    // All sizes below are output pixels. A shared baseline groups the time
    // with its own frame. Outside the sequence, captions are only used for a board.
    func render() throws -> CGImage {
        guard !cells.isEmpty else { throw ProgramError("没有可排印的画面") }
        let first = cells[0].image
        let ratio = CGFloat(first.width) / CGFloat(max(1,first.height))
        let n = cells.count
        let columns: Int
        if mixed {
            columns = min(n,n > 20 ? 5 : (n > 6 ? 4 : 3))
        } else if ratio < 0.88 {
            columns = n <= 6 ? n : (n <= 8 ? 4 : 6)
        } else if ratio < 1.3 {
            columns = n <= 4 ? n : (n == 6 ? 3 : 4)
        } else {
            columns = n <= 4 ? 2 : (n <= 6 ? 3 : 4)
        }
        let rows = Int(ceil(Double(n)/Double(columns)))
        let gap:CGFloat = mixed ? 30 : 18
        let margin:CGFloat = 86
        let top:CGFloat = 182
        let width: CGFloat = columns == 1 ? 1600 : (n > 12 ? 3400 : 3000)
        let w = floor((width-margin*2-gap*CGFloat(columns-1))/CGFloat(columns))
        let h = floor(mixed ? min(820,w*1.02) : min(1280,w/ratio))
        let noteHeight: CGFloat = mixed && cells.contains(where:{ !$0.note.trimmed.isEmpty }) ? 90 : 0
        let rowExtra: CGFloat = mixed ? 138 + noteHeight : 90
        let height = top + (h+rowExtra)*CGFloat(rows) + 22
        guard width*height < 56000000, let ctx = CGContext(data:nil,width:Int(width),height:Int(height),bitsPerComponent:8,
            bytesPerRow:0,space:CGColorSpace(name:CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
            bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else { throw ProgramError("拼图过大，请减少所选画面") }
        let ink = CGColor(gray:0.085,alpha:1)
        let gray = CGColor(gray:0.35,alpha:1)
        ctx.setFillColor(CGColor(red:0.975,green:0.973,blue:0.961,alpha:1))
        ctx.fill(CGRect(x:0,y:0,width:width,height:height))
        ctx.interpolationQuality = .high
        func type(_ s:String, _ size:CGFloat, _ weight:String, _ color:CGColor) -> NSAttributedString {
            let f = CTFontCreateWithName(weight as CFString,size,nil)
            return NSAttributedString(string:s,attributes:[
                NSAttributedString.Key(kCTFontAttributeName as String):f,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String):color
            ])
        }
        func line(_ s:String, size:CGFloat, at x:CGFloat, y:CGFloat, fit:CGFloat,
                  face:String = "PingFangSC-Regular",color:CGColor = CGColor(gray:0.085,alpha:1),right:Bool=false) {
            guard !s.isEmpty, fit > 0 else { return }
            let original = CTLineCreateWithAttributedString(type(s,size,face,color))
            let token = CTLineCreateWithAttributedString(type("…",size,face,color))
            let clipped = CTLineCreateTruncatedLine(original,Double(fit),.end,token) ?? original
            let len = CGFloat(CTLineGetTypographicBounds(clipped,nil,nil,nil))
            ctx.textPosition = CGPoint(x:right ? x-len : x,y:height-y)
            CTLineDraw(clipped,ctx)
        }
        let titleWidth = width-2*margin-min(610,width*0.34)
        line(title,size:54,at:margin,y:author.isEmpty ? 116 : 94,fit:titleWidth,face:"PingFangSC-Semibold",color:ink)
        line(author,size:29,at:margin,y:143,fit:titleWidth,color:gray)
        line(period,size:32,at:width-margin,y:author.isEmpty ? 115 : 139,fit:min(600,width*0.33),
             face:mixed ? "PingFangSC-Medium" : "Menlo-Regular",color:gray,right:true)
        for (i,cell) in cells.enumerated() {
            let x = margin + CGFloat(i%columns)*(w+gap)
            let y = top + CGFloat(i/columns)*(h+rowExtra)
            let target = CGRect(x:x,y:height-y-h,width:w,height:h)
            let iw = CGFloat(cell.image.width), ih = CGFloat(cell.image.height)
            let scale = min(w/iw,h/ih)
            let destination = CGRect(x:target.midX-iw*scale/2,y:target.midY-ih*scale/2,
                                     width:iw*scale,height:ih*scale)
            ctx.setFillColor(CGColor(gray:0.914,alpha:1))
            ctx.fill(target)
            ctx.draw(cell.image,in:destination)
            let baseline = y+h+41
            if mixed {
                line(cell.caption,size:30,at:x,y:baseline,fit:w,face:"PingFangSC-Medium")
                line(cell.time,size:24,at:x,y:baseline+40,fit:w,face:"Menlo-Regular",color:gray)
                if !cell.note.trimmed.isEmpty {
                    let note = type(cell.note.labelText,26,"PingFangSC-Regular",gray)
                    let setter = CTTypesetterCreateWithAttributedString(note)
                    var lo = 0
                    for r in 0..<2 where lo < note.length {
                        let take = max(1,CTTypesetterSuggestLineBreak(setter,lo,Double(w)))
                        let length = r == 0 ? min(take,note.length-lo) : note.length-lo
                        let row = note.attributedSubstring(from:NSRange(location:lo,length:length)).string
                        line(row,size:26,at:x,y:baseline+(cell.time.isEmpty ? 42 : 86)+CGFloat(r*37),fit:w,color:gray)
                        lo += length
                    }
                }
            } else {
                line(cell.time,size:26,at:x,y:baseline,fit:w,face:"Menlo-Regular",color:gray)
            }
        }
        guard let result = ctx.makeImage() else { throw ProgramError("无法生成分镜图") }
        return result
    }
}

enum Exporter {
    static func writeBoard(_ board:ExportBatch, library:FilmLibrary, parent:URL, progress:@escaping(Int)->Void = {_ in}) async throws -> URL {
        guard !board.items.isEmpty else { throw ProgramError("请先选择画面") }
        let fm = FileManager.default
        let parent = parent.standardizedFileURL.resolvingSymlinksInPath()
        guard !parent.pathComponents.contains(where:{$0.lowercased().hasSuffix(".library")}) else {
            throw ProgramError("请选一个 Eagle 资源库以外的文件夹。")
        }
        let pack = parent.appendingPathComponent(".reelmap-"+UUID().uuidString,isDirectory:true)
        try fm.createDirectory(at:pack,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        defer { if fm.fileExists(atPath:pack.path) { try? fm.removeItem(at:pack) } }
        var body = "# "+board.title+"\n\n"
        for (i,clip) in board.items.enumerated() {
            try Task.checkCancellation()
            guard let h = library.hit(clip.point) else { throw ProgramError("请先找回「\(clip.title)」的原件") }
            let file = String(format:"%03d.png",i+1)
            let bitmap: CGImage
            if let points = clip.moments, points.count >= 2, h.media.video {
                let sheet = try await SheetSource.motion(h.media,points:points)
                bitmap = try sheet.render()
                let folder = pack.appendingPathComponent(String(format:"%03d",i+1),isDirectory:true)
                try fm.createDirectory(at:folder,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
                for (j,t) in points.enumerated() {
                    try Task.checkCancellation()
                    let frame = try await Frames.read(h.media,at:t)
                    let stamp = frame.time.clock(3).replacingOccurrences(of:":",with:"-")
                    let part = String(format:"%02d-",j+1) + stamp + ".png"
                    try Pixels.encode(frame.image).write(to:folder.appendingPathComponent(part),options:.withoutOverwriting)
                }
            } else {
                bitmap = try await Frames.read(h.media,at:clip.point.time).image
            }
            try Pixels.encode(bitmap).write(to:pack.appendingPathComponent(file),options:.withoutOverwriting)
            body += "![]("+file+")\n\n"+clip.attribution+"\n\n"
            progress(i+1)
        }
        try Data(body.utf8).write(to:pack.appendingPathComponent("出处.md"),options:.withoutOverwriting)
        if board.items.count <= 48 {
            let summary = try await SheetSource.board(board,library:library)
            try Pixels.encode(summary.render()).write(to:pack.appendingPathComponent("总览.png"),options:.withoutOverwriting)
        }
        try Task.checkCancellation()
        let base = board.title.fileLabel
        var final = parent.appendingPathComponent(base,isDirectory:true)
        var k = 2
        while fm.fileExists(atPath:final.path) {
            final = parent.appendingPathComponent(base+" "+String(k),isDirectory:true)
            k += 1
        }
        try fm.moveItem(at:pack,to:final)
        return final
    }
}
