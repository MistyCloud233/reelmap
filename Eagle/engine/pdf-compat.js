'use strict';
// Compatibility for the Chromium version used by Eagle 4.0. Install only
// missing built-ins, only when the library actually contains a PDF.
(() => {
  const define=(obj,name,value)=>{
    if(!obj[name])Object.defineProperty(obj,name,{value,configurable:true,writable:true});
  };
  const transfer=function(size=this.byteLength){
    if(size===this.byteLength)return structuredClone(this,{transfer:[this]});
    const out=new ArrayBuffer(size);
    new Uint8Array(out).set(new Uint8Array(this,0,Math.min(size,this.byteLength)));
    structuredClone(this,{transfer:[this]});
    return out;
  };
  define(ArrayBuffer.prototype,'transferToFixedLength',transfer);
  define(ArrayBuffer.prototype,'transfer',transfer);
  define(Promise,'withResolvers',function(){
    let resolve,reject;
    const promise=new this((yes,no)=>{resolve=yes;reject=no;});
    return {promise,resolve,reject};
  });
  define(Map.prototype,'getOrInsert',function(key,val){
    if(!this.has(key))this.set(key,val);
    return this.get(key);
  });
  define(Map.prototype,'getOrInsertComputed',function(key,make){
    if(!this.has(key))this.set(key,make(key));
    return this.get(key);
  });
  define(Set.prototype,'intersection',function(other){return new Set([...this].filter(x=>other.has(x)));});
  define(Set.prototype,'difference',function(other){return new Set([...this].filter(x=>!other.has(x)));});
  define(Array.prototype,'toSpliced',function(...args){const copy=Array.from(this);copy.splice(...args);return copy;});
})();
