'use strict';
const fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
const {Cache,scan,stampOf,mapLimit,compress}=require('./library.cjs');
const {bytes}=require('./paint.cjs');
const {presentation}=require('./timing.cjs');
const {closest,point}=require('./query.cjs');

function sampleTimes(row,quick=false){
  if(!row.video)return [0];
  const duration=row.duration;
  if(!(duration>0))return [0];
  const n=Math.max(1,Math.min(96,Math.ceil(duration/1.2),Math.floor(duration/row.step)));
  const values=Array.from({length:n},(_,i)=>point(row,duration*(i+.5)/n));
  if(n===1&&duration>=row.step*2)values.push(point(row,duration*.85));
  return quick?[values[Math.floor(values.length/3)]]:values;
}
function metadata(row){
  const {id,folders,tags,ext,kind,added,duration,w,h,star,palette,site,noted,markers}=row;
  return {id,title:row.title?.slice(0,100),folders,tags,ext,kind,added,duration,w,h,star,palette,site,noted,markers:markers.map(m=>m.time)};
}
class Indexer {
  constructor(root,paint,model,emit,base){
    this.root=root;this.paint=paint;this.model=model;this.emit=emit;this.base=base;
    this.stopped=false;this.closed=false;this.busy=false;this.items=[];this.lookup=new Map();this.lastTiming=null;
  }
  stop(){this.stopped=true;}
  close(){this.stop();this.closed=true;this.paint.stop();this.model.stop();}
  async load(){
    const info=await scan(this.root,()=>!this.closed);
    const cache=new Cache(info.root,this.base);
    const issues=info.issues;
    const groups=await mapLimit(info.items,8,async row=>{
      if(this.closed)return [];
      if(row.kind!=='pdf')return [row];
      let pages=0;
      try{
        const old=JSON.parse(await fs.readFile(cache.filename(row,'pages.json'),'utf8'));
        if(old.stamp===row.stamp&&Number.isInteger(old.count)&&old.count>0&&old.count<=10000)pages=old.count;
      }catch{}
      const pageCount=pages||1;
      return Array.from({length:pageCount},(_,i)=>({...row,key:row.id+'~'+(i+1),page:i+1,pageCount,unpaged:!pages}));
    });
    const items=groups.flat();
    await mapLimit(items,8,async row=>{if(!this.closed)await cache.read(row);});
    if(this.closed)throw new Error('检索已关闭。');
    this.cache=cache;this.catalog=info;this.items=items;this.issues=issues;
    this.lookup=new Map(items.map(m=>[m.key,m]));
    this.lastTiming=null;
    return this.status();
  }
  status(){
    const originals=this.catalog?.items||[];
    const frames=this.items.reduce((n,m)=>n+m.frames.length,0);
    return {portable:true,native:false,legacy:false,originals:originals.length,
      videos:originals.filter(m=>m.video).length,stills:originals.filter(m=>m.kind==='still').length,
      documents:originals.filter(m=>m.kind==='pdf').length,pages:this.items.filter(m=>m.page&&!m.unpaged).length,
      frames:this.items.reduce((n,m)=>n+(m.video?m.frames.length:0),0),indexed:frames,
      waiting:this.items.filter(m=>!m.complete&&!m.failed).length,busy:this.busy,
      unread:this.issues.length,issues:this.issues.slice(0,120)};
  }
  facets(){return {rows:this.items.filter(row=>row.page<=1).map(metadata),folders:this.catalog.folders};}
  async get({key,stamp}){
    const row=this.lookup.get(key);
    if(!row||this.closed||stamp&&stamp!==row.stamp||await stampOf(row.original).catch(()=>null)!==row.stamp)
      throw new Error('原件已移动或替换，请更新素材库。');
    return row;
  }
  async timing(row){
    if(!row.video)return null;
    if(this.lastTiming?.row===row)return this.lastTiming.task;
    const task=presentation(row).catch(()=>null);
    this.lastTiming={row,task};
    return task;
  }
  async thumb({key,n}){
    const row=this.lookup.get(key);
    if(!row)return '';
    const frame=row.frames[n];
    if(frame&&(row.video||row.page||!row.thumbnail)){
      const file=this.cache.thumbnail(row,frame);
      try{if((await fs.lstat(file)).isFile())return pathToFileURL(file).href;}catch{}
    }
    if(row.thumbnail&&row.page<=1)return row.thumbnail;
    if(row.video||row.page){
      try{return (await this.paint.image(row,row.times[n]||0,320)).image;}catch{return '';}
    }
    return row.url;
  }
  async expandPDF(row){
    const count=await this.paint.pages(row);
    if(!(count>=1&&count<=10000))throw new Error('PDF 页数超出范围。');
    if(this.closed)return;
    const pageRows=Array.from({length:count},(_,i)=>({...row,key:row.id+'~'+(i+1),page:i+1,pageCount:count,unpaged:false}));
    await mapLimit(pageRows,8,page=>this.cache.read(page));
    const idx=this.items.indexOf(row);
    if(idx<0||this.closed)return;
    this.items.splice(idx,1,...pageRows);
    for(const m of pageRows)this.lookup.set(m.key,m);
    await this.cache.write(this.cache.filename({...row,key:row.id},'pages.json'),JSON.stringify({count,stamp:row.stamp}));
  }
  async index(row,quick){
    const player=await this.paint.open(row,row.page?620:1700);
    try{
      if(row.video&&!row.verifiedFPS)await this.timing(row);
      const desired=sampleTimes(row),times=quick?sampleTimes(row,true):desired;
      const data=row.frames.map(f=>({t:f.t,vector:Buffer.from(f.vector.array.buffer,f.vector.array.byteOffset,f.vector.array.byteLength).toString('base64'),
        layout:Buffer.from(f.layout.array.buffer,f.layout.array.byteOffset,64).toString('base64'),
        palette:Buffer.from(f.palette.array.buffer,f.palette.array.byteOffset,64).toString('base64')}));
      let dirty=false;
      for(const t of times){
        if(this.stopped)break;
        if(data.some(f=>Math.abs(f.t-t)<.0001))continue;
        await player.seek(t);
        const features=player.features();
        const vector=await this.model.image(features.rgba);
        if(this.closed)return;
        data.push(compress({t,vector,...features}));
        dirty=true;
        if(row.video||row.page||!row.thumbnail){
          const thumb=bytes(player.draw(352),'image/jpeg',.8);
          await this.cache.write(this.cache.thumbnail(row,{t}),thumb);
        }
        if(data.length%5===0){
          await this.cache.commit(row,data,false);dirty=false;
        }
      }
      if(!this.closed&&data.length&&(dirty||data.length>=desired.length))
        await this.cache.commit(row,data,data.length>=desired.length);
    }finally{player.close();}
  }
  refresh(){
    if(this.busy)return {busy:true,started:false};
    this.busy=true;this.stopped=false;
    setTimeout(()=>this.build().then(()=>{
      this.busy=false;
      if(!this.closed)this.emit({...this.status(),event:'refreshed'});
    },e=>{
      this.busy=false;
      if(!this.closed)this.emit({event:'refreshError',error:e.message||'无法更新索引。'});
    }),0);
    return {busy:true,started:true};
  }
  async build(){
    await this.load();
    if(this.stopped)return;
    await this.cache.prepare();
    const failed=(row,error)=>{
      if(this.closed)return;
      if(error.model||['EPERM','EACCES','ENOSPC','EROFS'].includes(error.code))throw error;
      row.failed=true;
      this.issues.push({title:row.title,reason:row.page?'PDF 加密或无法读取':'当前 Eagle 无法读取原件'});
    };
    const docs=this.items.filter(row=>row.unpaged);
    for(const [i,row] of docs.entries()){
      if(this.stopped)return;
      this.emit({event:'progress',stage:'检查 PDF',done:i,count:docs.length});
      try{await this.expandPDF(row);}catch(e){failed(row,e);}
    }
    // Give each original a searchable result before filling in long videos.
    for(const quick of [true,false]){
      const work=this.items.filter(m=>!m.failed&&!m.complete&&(!quick||!m.frames.length));
      for(const [i,row] of work.entries()){
        if(this.stopped)return;
        this.emit({event:'progress',stage:quick?'识别素材':'补充视频画面',done:i,count:work.length});
        try{await this.index(row,quick);}catch(e){failed(row,e);}
        if(i===0||i%10===9)this.emit({event:'partial',...this.status()});
      }
    }
    if(!this.stopped&&!this.issues.length)await this.cache.prune(this.items);
  }
}
module.exports={Indexer,sampleTimes,metadata};
