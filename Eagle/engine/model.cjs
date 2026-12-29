'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const file=async name=>new Uint8Array(await fs.readFile(path.join(__dirname,'../runtime',name)));
class Model {
  constructor(view){
    this.view=view;this.worker=null;this.serial=0;this.cache=new Map();this.pending=new Map();
    this.loaded=new Set();this.closed=false;this.queue=Promise.resolve();
  }
  start(){
    if(this.closed)throw new Error('检索已关闭。');
    if(this.worker)return;
    const worker=new this.view.Worker(new URL('./engine/encoder.mjs',this.view.location.href).href,{type:'module',name:'Reelmap'});
    this.worker=worker;
    worker.onmessage=({data:{id,vector,error}})=>{
      const item=this.pending.get(id);
      if(!item||worker!==this.worker)return;
      this.pending.delete(id);clearTimeout(item.timer);
      if(error)return item.reject(new Error(error));
      item.resolve(vector);
    };
    worker.onerror=e=>{e.preventDefault();if(worker===this.worker)this.release(new Error(e.message||'无法打开本地模型。'));};
  }
  release(reason){
    const worker=this.worker;
    this.worker=null;this.loaded.clear();
    for(const item of this.pending.values()){
      clearTimeout(item.timer);
      item.reject(reason);
    }
    this.pending.clear();
    worker?.terminate();
  }
  stop(){this.closed=true;this.cache.clear();this.release(new Error('检索已关闭。'));}
  async encode(payload){
    this.start();
    const kind=payload.rgba?'vision':'text',id=++this.serial;
    if(!this.loaded.size)payload.wasm=await file('ort-wasm-simd-threaded.wasm');
    if(!this.loaded.has(kind)){
      payload.weights=await file('models/'+kind+'_model_quantized.onnx');
      if(kind==='text'){
        payload.tokens=await file('models/tokenizer.json');
        payload.config=await file('models/tokenizer_config.json');
      }
    }
    if(this.closed||!this.worker)throw new Error('检索已关闭。');
    const vector=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.release(new Error('模型响应超时。')),120000);
      this.pending.set(id,{resolve,reject,timer});
      const transfer=Object.values(payload).filter(x=>x?.buffer).map(x=>x.buffer);
      this.worker.postMessage({id,...payload},transfer);
    });
    this.loaded.add(kind);
    return vector;
  }
  run(payload){
    const item=this.queue.then(()=>this.encode(payload)).catch(e=>{
      this.release(e);
      if(this.closed)throw new Error('检索已关闭。');
      const error=new Error('内置模型暂时不可用，请检查可用内存和插件安装包。',{cause:e});
      error.model=true;throw error;
    });
    this.queue=item.catch(()=>{});
    return item;
  }
  async text(query){
    query=String(query).trim().slice(0,512);
    if(this.cache.has(query))return this.cache.get(query);
    const value=await this.run({text:query});
    if(this.cache.size>=96)this.cache.delete(this.cache.keys().next().value);
    this.cache.set(query,value);
    return value;
  }
  image(rgba){return this.run({rgba});}
}
module.exports={Model};
