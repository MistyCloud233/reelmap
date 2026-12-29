import AppKit
import CoreGraphics
import Foundation

// Each page has its own stable search result. The original URL and the Eagle
// item ID are shared. All drawing happens in memory.
enum Paper {
    static func pages(in item:Media) throws -> [Media] {
        guard let pdf = CGPDFDocument(item.file as CFURL),pdf.numberOfPages>0 else {
            throw ProgramError("PDF 无法读取")
        }
        guard pdf.isUnlocked,pdf.allowsCopying else {throw ProgramError("PDF 已加锁或禁止复制")}
        return (1...pdf.numberOfPages).map { i in
            var page = item
            page.id = item.id+"~"+String(i)
            page.page = i
            page.pageCount = pdf.numberOfPages
            page.title = item.title+"  第 \(i) 页"
            page.duration = 0
            return page
        }
    }

    static func raster(_ item:Media,side:Int) -> CGImage? {
        guard let n = item.page, n > 0, let doc = CGPDFDocument(item.file as CFURL),doc.isUnlocked,
              doc.allowsCopying,n <= doc.numberOfPages,let p = doc.page(at:n) else {return nil}
        let box = p.getBoxRect(.cropBox)
        let rotate = abs(p.rotationAngle) % 180 == 90
        let w = rotate ? box.height : box.width
        let h = rotate ? box.width : box.height
        guard w.isFinite,h.isFinite,w > 0,h > 0 else {return nil}
        let scale = CGFloat(max(1,min(8192,side)))/max(w,h)
        let width = max(1,Int((w*scale).rounded())),height = max(1,Int((h*scale).rounded()))
        let target = CGRect(x:0,y:0,width:width,height:height)
        guard let ctx = CGContext(data:nil,width:width,height:height,bitsPerComponent:8,bytesPerRow:0,
                                  space:CGColorSpace(name:CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else {return nil}
        ctx.setFillColor(CGColor(gray:1,alpha:1))
        ctx.fill(target)
        ctx.interpolationQuality = .high
        ctx.concatenate(p.getDrawingTransform(.cropBox,rect:target,rotate:0,preserveAspectRatio:true))
        ctx.drawPDFPage(p)
        return ctx.makeImage()
    }

    static func svg(_ file:URL,side:Int) -> CGImage? {
        guard let bytes = try? file.resourceValues(forKeys:[.fileSizeKey]).fileSize,bytes < 16*1024*1024,
              let data = try? Data(contentsOf:file),let source=String(data:data,encoding:.utf8),
              source.range(of:#"(?i)<!ENTITY|<!DOCTYPE|<script|<foreignObject|@import|(?:href|src)\s*=\s*['"]\s*[^#]|url\(\s*['"]?\s*(?:https?:|file:|//)"#,options:.regularExpression) == nil,
              let image = NSImage(data:data),image.size.width.isFinite,image.size.height.isFinite,
              image.size.width > 0,image.size.height > 0 else {return nil}
        let scale = CGFloat(min(4096,max(1,side)))/max(image.size.width,image.size.height)
        let w = max(1,Int((image.size.width*scale).rounded()))
        let h = max(1,Int((image.size.height*scale).rounded()))
        let target = CGRect(x:0,y:0,width:w,height:h)
        guard let ctx = CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,
            space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else {return nil}
        NSGraphicsContext.saveGraphicsState()
        defer {NSGraphicsContext.restoreGraphicsState()}
        NSGraphicsContext.current = NSGraphicsContext(cgContext:ctx,flipped:false)
        image.draw(in:target,from:.zero,operation:.sourceOver,fraction:1)
        return ctx.makeImage()
    }
    static func bitmap(_ item:Media,side:Int) -> CGImage? {
        if item.page != nil {return raster(item,side:side)}
        if item.file.pathExtension.lowercased()=="svg" {return svg(item.file,side:side)}
        return Pixels.image(url:item.file,maxSide:side)
    }
}
