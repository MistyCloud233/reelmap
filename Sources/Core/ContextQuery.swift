import Foundation
import CoreML
import Accelerate

final class ContextQuery {
    private let model:MLModel
    private let tokenizer:UnsafeMutableRawPointer
    private var recent = [String:[Float]]()
    private var reference: (UUID,[Float])?
    private var vision:VisionEncoder?
    private let directory:URL
    init(_ directory:URL) throws {
        self.directory = directory
        let cfg = MLModelConfiguration()
        cfg.computeUnits = .cpuOnly
        model = try MLModel(contentsOf:directory.appendingPathComponent("Tokens.mlmodelc"),configuration:cfg)
        let file = directory.appendingPathComponent("query.spm.fb")
        guard let processor = file.path.withCString({jj_load_tokenizer($0)}) else {throw ProgramError("补充模型的分词器无法读取")}
        tokenizer = processor
    }
    deinit {jj_release_tokenizer(tokenizer)}
    func tokens(_ text:String) throws -> [Int32] {
        var ids = [Int32](repeating:0,count:64)
        let short = String(text.prefix(512)).lowercased()
        let n = short.withCString { chars in
            ids.withUnsafeMutableBufferPointer { buffer in jj_encode(tokenizer,chars,buffer.baseAddress,63) }
        }
        guard n > 0 && n < 64 else {throw ProgramError("没有识别出文字，请换个说法")}
        ids[Int(n)] = 1
        return ids
    }
    func encode(_ text:String) throws -> [Float] {
        if let hit = recent[text] {return hit}
        let input = try MLMultiArray(shape:[1,64],dataType:.int32)
        let ids = try tokens(text)
        ids.withUnsafeBufferPointer { input.dataPointer.assumingMemoryBound(to:Int32.self).update(from:$0.baseAddress!,count:ids.count) }
        let v = try Feature.measure(model,name:"tokens",input:MLFeatureValue(multiArray:input),dimension:ContextIndexer.width)
        if recent.count > 56 {recent.removeAll()}
        recent[text] = v
        return v
    }
    func encode(_ photo:Reference) throws -> [Float] {
        if let entry = reference,entry.0 == photo.id {return entry.1}
        if vision == nil {vision = try VisionEncoder(models:directory,size:256,dimension:ContextIndexer.width,query:true)}
        guard let vision else {throw ProgramError("补充图像模型无法读取")}
        let v = try vision.vector(photo.cg)
        reference = (photo.id,v)
        return v
    }
}

final class ContextMatrix {
    let data:[Float]
    let index:[Int]
    init?(_ records:[RecordHeader],db:Cache) {
        guard let rows = try? db.contextVectors(records),!rows.rows.isEmpty else {return nil}
        data = rows.data
        index = rows.rows
    }
    func scores(_ vector:[Float]) -> [Float] {
        let width = ContextIndexer.width
        guard vector.count == width,index.count < Int(Int32.max) else {return []}
        var result = [Float](repeating:0,count:index.count)
        cblas_sgemv(CblasRowMajor,CblasNoTrans,Int32(index.count),Int32(width),1,data,Int32(width),vector,1,0,&result,1)
        return result
    }
}
