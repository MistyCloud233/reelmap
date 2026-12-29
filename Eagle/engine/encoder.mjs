'use strict';
// The worker cannot read the filesystem. It receives model bytes and tensors
// from the plugin, and returns only normalized vectors.
import * as ort from '../runtime/ort.wasm.bundle.min.mjs';
import {Tokenizer} from '../runtime/tokenizers.mjs';
ort.env.wasm.numThreads=self.crossOriginIsolated?Math.max(1,Math.min(3,(self.navigator.hardwareConcurrency||2)-1)):1;
ort.env.wasm.proxy=false;
ort.env.logLevel='error';
const sessions=new Map();
let tokenizer;
function tokens(text){
  if(!tokenizer)throw new Error('Tokenizer unavailable');
  const ids=tokenizer.encode(text.trim().toLowerCase()).ids.slice(0,64);
  if(ids.length===64)ids[63]=1;
  else if(ids.at(-1)!==1)ids.push(1);
  const input=new BigInt64Array(64);
  input.set(ids.map(BigInt));
  return new ort.Tensor('int64',input,[1,64]);
}
function pixels(bytes){
  const area=224*224;
  if(bytes.length!==4*area)throw new Error('Unexpected input size');
  const input=new Float32Array(area*3);
  for(let i=0,j=0;i<area;i++,j+=4){
    input[i]=bytes[j]/127.5-1;
    input[i+area]=bytes[j+1]/127.5-1;
    input[i+2*area]=bytes[j+2]/127.5-1;
  }
  return new ort.Tensor('float32',input,[1,3,224,224]);
}
async function encode(message){
  const kind=typeof message.text==='string'?'text':'vision';
  if(message.wasm)ort.env.wasm.wasmBinary=message.wasm;
  if(message.tokens){
    const parse=raw=>JSON.parse(new TextDecoder().decode(raw));
    tokenizer=new Tokenizer(parse(message.tokens),parse(message.config));
  }
  if(!sessions.has(kind)){
    const bytes=message.weights;
    const session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
    sessions.set(kind,session);
  }
  const input=kind==='text'?tokens(message.text):pixels(message.rgba);
  let result;
  try {
    result=await sessions.get(kind).run({[kind==='text'?'input_ids':'pixel_values']:input},['pooler_output']);
    const vector=result.pooler_output.data;
    let norm=0;
    for(const v of vector)norm+=v*v;
    if(vector.length!==768||!Number.isFinite(norm)||norm<1e-12)throw new Error('Invalid model output');
    const scale=1/Math.sqrt(norm);
    return Float32Array.from(vector,v=>v*scale);
  } finally {
    input.dispose();
    for(const tensor of Object.values(result||{}))tensor.dispose();
  }
}
let tail=Promise.resolve();
self.onmessage=({data:message})=>{
  tail=tail.then(()=>encode(message)).then(vector=>self.postMessage({id:message.id,vector},[vector.buffer]))
    .catch(error=>self.postMessage({id:message.id,error:String(error?.message||error).slice(0,400)}));
};
