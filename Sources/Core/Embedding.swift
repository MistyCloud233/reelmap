import Foundation
import Accelerate
import CoreML
import CoreGraphics
import Vision
import ImageIO

struct WordPiece {
    let vocab: [String:Int32]

    init(file: URL) throws {
        let words = try String(contentsOf: file, encoding: .utf8)
            .components(separatedBy: "\n")
        var map = [String:Int32](minimumCapacity: words.count)
        for (i, word) in words.enumerated() where !word.isEmpty { map[word] = Int32(i) }
        guard map["[CLS]"] == 101, map["[SEP]"] == 102, map["[UNK]"] == 100,
              map["[PAD]"] == 0, map["书"] == 741 else { throw ProgramError("词表与检索模型不匹配") }
        vocab = map
    }

    private func independent(_ u: Unicode.Scalar) -> Bool {
        switch u.value {
        case 0x4E00...0x9FFF, 0x3400...0x4DBF, 0x20000...0x2A6DF, 0x2A700...0x2B73F,
             0x2B740...0x2B81F, 0x2B820...0x2CEAF, 0xF900...0xFAFF, 0x2F800...0x2FA1F,
             33...47, 58...64, 91...96, 123...126: return true
        default: return CharacterSet.punctuationCharacters.contains(u)
        }
    }

    func encode(_ text: String) -> [Int32] {
        var basic = [String]()
        var buffer = ""
        func flush() {
            if !buffer.isEmpty { basic.append(buffer); buffer.removeAll(keepingCapacity: true) }
        }
        for u in String(text.prefix(1024)).lowercased().decomposedStringWithCanonicalMapping.unicodeScalars {
            if u.properties.isWhitespace { flush(); continue }
            if CharacterSet.controlCharacters.contains(u) || u.value == 0xFFFD || u.properties.generalCategory == .nonspacingMark { continue }
            if independent(u) { flush(); basic.append(String(u)) }
            else { buffer.unicodeScalars.append(u) }
        }
        flush()
        var ids: [Int32] = [101]
        for token in basic {
            if ids.count >= 63 { break }
            if let id = vocab[token] { ids.append(id); continue }
            let chars = Array(token)
            if chars.count > 100 { ids.append(100); continue }
            var offset = 0, pieces = [Int32]()
            while offset < chars.count {
                var end = chars.count
                while end > offset {
                    let value = (offset > 0 ? "##" : "") + String(chars[offset..<end])
                    if let id = vocab[value] { pieces.append(id); break }
                    end -= 1
                }
                if end == offset { pieces = [100]; break }
                offset = end
            }
            ids += pieces
        }
        ids = Array(ids.prefix(63))
        ids.append(102)
        ids += Array(repeating: 0, count: 64 - ids.count)
        return ids
    }
}

enum Feature {
    static let semantic = 512
    static let grid = 64
    static let palette = 64
    static let full = semantic + grid + palette
    static let shapeRange = semantic..<(semantic+grid)
    static let colorRange = (semantic+grid)..<full

    static func normalize(_ v: [Float]) -> [Float] {
        let n = sqrt(vDSP.sumOfSquares(v))
        return n > 0.000001 && n.isFinite ? vDSP.divide(v, n) : [Float](repeating: 0, count:v.count)
    }

    // Spatial contrast is separate from the color histogram. A query can ask for
    // a similar distribution of light without privileging the depicted subject.
    static func appearance(_ cg: CGImage) -> [Float] {
        let w = 24
        var rgba = [UInt8](repeating: 0, count: w*w*4)
        rgba.withUnsafeMutableBytes { raw in
            let color = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
            guard let ctx = CGContext(data: raw.baseAddress, width: w, height: w, bitsPerComponent: 8,
                                      bytesPerRow: w*4, space:color, bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return }
            ctx.interpolationQuality = .medium
            let rect = CGRect(x:0,y:0,width:w,height:w)
            ctx.setFillColor(gray:1,alpha:1)
            ctx.fill(rect)
            ctx.draw(cg,in:rect)
        }
        var shade = [Float](repeating:0,count:grid)
        var color = [Float](repeating:0,count:palette)
        for y in 0..<w {
            for x in 0..<w {
                let i = (y*w+x)*4
                let r = Float(rgba[i]), g = Float(rgba[i+1]), b = Float(rgba[i+2])
                shade[(y/3)*8+x/3] += (r*0.299 + g*0.587 + b*0.114) / (9*255)
                // Trilinear weights avoid a hard jump when a color crosses a bin.
                let fr = r / 85, fg = g / 85, fb = b / 85
                let ir = min(2,Int(fr)), ig = min(2,Int(fg)), ib = min(2,Int(fb))
                let dr = fr-Float(ir), dg = fg-Float(ig), db = fb-Float(ib)
                for a in 0...1 {
                    for b in 0...1 {
                        let weight = (a == 1 ? dr : 1-dr) * (b == 1 ? dg : 1-dg)
                        let p = ((ir+a)*4 + ig+b)*4 + ib
                        color[p] += weight*(1-db)
                        color[p+1] += weight*db
                    }
                }
            }
        }
        let mean = vDSP.mean(shade)
        let centered = vDSP.add(-mean, shade)
        let norm = sqrt(vDSP.sumOfSquares(centered))
        return vDSP.divide(centered, max(0.18,norm)) + normalize(color.map(sqrt))
    }

    static func measure(_ model: MLModel, name: String, input: MLFeatureValue, dimension:Int = Feature.semantic) throws -> [Float] {
        let features = try MLDictionaryFeatureProvider(dictionary:[name:input])
        let output = try model.prediction(from:features)
        guard let a = output.featureValue(for:"embedding")?.multiArrayValue, a.count == dimension,
              a.dataType == .float32, a.strides.last?.intValue == 1 else { throw ProgramError("模型输出格式不匹配") }
        let v = Array(UnsafeBufferPointer(start:a.dataPointer.assumingMemoryBound(to:Float.self), count:dimension))
        guard vDSP.sumOfSquares(v).isFinite, vDSP.sumOfSquares(v) > 0.00001 else { throw ProgramError("未能提取画面特征") }
        return normalize(v)
    }
}

final class TextEncoder {
    private let model: MLModel
    private let tokenizer: WordPiece
    init(models: URL) throws {
        tokenizer = try WordPiece(file: models.appendingPathComponent("vocab.txt"))
        let cfg = MLModelConfiguration()
        cfg.computeUnits = .cpuOnly
        model = try MLModel(contentsOf: models.appendingPathComponent("Tokens.mlmodelc"), configuration:cfg)
    }
    func vector(_ text:String) throws -> [Float] {
        let ids = tokenizer.encode(text)
        let contents = ids.dropFirst().prefix(while: { $0 != 102 })
        guard contents.contains(where: { $0 != 100 }) else { throw ProgramError("没有识别出文字，请换个说法") }
        let tokens = try MLMultiArray(shape:[1,64],dataType:.int32)
        ids.withUnsafeBufferPointer { buf in
            if let p = buf.baseAddress { tokens.dataPointer.assumingMemoryBound(to:Int32.self).update(from:p,count:64) }
        }
        return try Feature.measure(model,name:"tokens",input:MLFeatureValue(multiArray:tokens))
    }
}

final class VisionEncoder {
    private let model: MLModel
    private let size:Int
    private let dimension:Int
    init(models:URL,size:Int = 224,dimension:Int = Feature.semantic,query:Bool = false) throws {
        self.size = size
        self.dimension = dimension
        let cfg = MLModelConfiguration()
        cfg.computeUnits = query ? .cpuOnly : .all
        model = try MLModel(contentsOf: models.appendingPathComponent("Vision.mlmodelc"), configuration:cfg)
    }
    func vector(_ image: CGImage) throws -> [Float] {
        let value = try MLFeatureValue(cgImage:image,pixelsWide:size,pixelsHigh:size,
            pixelFormatType:kCVPixelFormatType_32BGRA,options:[.cropAndScale:VNImageCropAndScaleOption.scaleFill.rawValue])
        return try Feature.measure(model,name:"image",input:value,dimension:dimension)
    }
}

enum Pixels {
    static func image(url:URL, maxSide:Int = 1800) -> CGImage? {
        guard maxSide > 0, let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
        let options: [CFString:Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceThumbnailMaxPixelSize:maxSide,
            kCGImageSourceCreateThumbnailWithTransform:true,
            kCGImageSourceShouldCacheImmediately:true
        ]
        return CGImageSourceCreateThumbnailAtIndex(source,0,options as CFDictionary)
    }
    static func image(data:Data) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData,nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(source,0,[kCGImageSourceShouldCacheImmediately:true] as CFDictionary)
    }
    static func dimensions(url:URL) -> (Int,Int)? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL,nil),
              let info = CGImageSourceCopyPropertiesAtIndex(source,0,nil) as? [CFString:Any],
              let w = info[kCGImagePropertyPixelWidth] as? Int, let h = info[kCGImagePropertyPixelHeight] as? Int else { return nil }
        let orientation = info[kCGImagePropertyOrientation] as? Int ?? 1
        return orientation >= 5 && orientation <= 8 ? (h,w) : (w,h)
    }
    static func encode(_ cg:CGImage, quality: Double? = nil) throws -> Data {
        let out = NSMutableData()
        let type = quality == nil ? "public.png" : "public.jpeg"
        guard let dest = CGImageDestinationCreateWithData(out,type as CFString,1,nil) else { throw ProgramError("无法创建图片") }
        let options: [CFString:Any] = quality.map { [kCGImageDestinationLossyCompressionQuality:$0] } ?? [:]
        CGImageDestinationAddImage(dest,cg,options as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { throw ProgramError("无法保存图片") }
        return out as Data
    }
}
