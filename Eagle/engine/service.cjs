'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {Model}=require('./model.cjs');
const {Paint,bytes}=require('./paint.cjs');
const {Indexer}=require('./indexer.cjs');
const {find,seconds,point,tile,similarity}=require('./query.cjs');
const {nextTime}=require('./timing.cjs');
const {mapLimit}=require('./library.cjs');
const escapeMD=text=>String(text||'').replace(/\\/g,'\\\\').replace(/([<>[\]*_])/g,'\\$1').replace(/\s+/g,' ').trim();
function credit(row,part={}){
  const name=escapeMD(row.title);
  const site=row.link?'['+name+'](<'+row.link+'>)':name;
  const mark=row.video?seconds(part.time)+(part.end?' – '+seconds(part.end):''):row.page?'第 '+row.page+' 页':'在 Eagle 中查看';
  const url='eagle://item/'+row.id;
  const links=[site,escapeMD(row.by),'['+mark+']('+url+')'].filter(Boolean);
  if(row.previewOnly)links.push('Eagle 预览图');
  if(part.moments?.length)links.push('\n\n'+part.moments.map(seconds).join('   '));
  if(part.note)links.push('\n\n'+escapeMD(part.note));
  return {url,text:links.join('  ')};
}
function distances(a,b){
  let d=0;
  for(let i=0;i<a.length;i++)d+=Math.abs(a[i]-b[i]);
  return d/a.length;
}
function changingFrames(candidates,n){
  if(candidates.length<=n)return candidates;
  const values=candidates.map((s,i)=>i?distances(s.data,candidates[i-1].data):0);
  const chosen=new Set([0,candidates.length-1]);
  while(chosen.size<n){
    let high=-1,index=null;
    for(let i=1;i<candidates.length-1;i++){
      if(chosen.has(i))continue;
      const spacing=Math.min(...[...chosen].map(x=>Math.abs(i-x)));
      const score=(values[i]+8)*Math.min(1.5,spacing*n/candidates.length);
      if(score>high){high=score;index=i;}
    }
    if(index===null)break;
    chosen.add(index);
  }
  return [...chosen].sort((a,b)=>a-b).map(i=>candidates[i]);
}
function validSamples(row,request){
  const samples=request.moments||request.sample;
  if(!samples?.length)return [];
  if(!row.video||!Array.isArray(samples)||samples.length>16||samples.length<2||
    samples.some((t,i)=>!Number.isFinite(t)||t<0||t>=row.duration||i&&t<=samples[i-1]))
    throw new Error('分镜时间无效，请重新选择片段。');
  return samples;
}
function referenceURL(str){
  if(typeof str!=='string'||str.length>22500000||!/^[A-Za-z0-9+/]+={0,2}$/.test(str))throw new Error('请使用一张小于 16 MB 的图片。');
  const mime=str.startsWith('iVBOR')?'image/png':str.startsWith('R0lG')?'image/gif':str.startsWith('UklG')?'image/webp':
    str.startsWith('Qk')?'image/bmp':str.startsWith('PHN2')||str.startsWith('PD94b')?'image/svg+xml':'image/jpeg';
  return 'data:'+mime+';base64,'+str;
}
class Service{
  constructor({root,view,eagle,emit,cacheBase,paint,model}){
    this.paint=paint||new Paint(view,eagle);this.model=model||new Model(view);
    this.library=new Indexer(root,this.paint,this.model,emit,cacheBase);
    this.hits=[];this.revision=0;this.sequence=0;this.refID=0;this.ref=null;
  }
  stop(){++this.sequence;++this.refID;this.library.close();this.hits=[];this.ref=null;}
  page(offset=0){
    const items=this.hits.slice(offset,offset+100).map(hit=>tile(hit.row,hit.time,hit.end));
    return {items,total:this.hits.length,offset,version:String(this.revision)};
  }
  async reference(request){
    const epoch=++this.refID;
    const row=request.picture?{url:referenceURL(request.picture)}:await this.library.get(request);
    const source=await this.paint.open(row);
    try{
      await source.seek(point(row,request.time));
      const {rgba,layout,palette}=source.features();
      const image=source.draw(640).toDataURL('image/jpeg',.88),vector=await this.model.image(rgba);
      if(epoch===this.refID)this.ref={key:row.key,vector,layout,palette};
      return {image,name:row.title||'参考图'};
    }finally{source.close();}
  }
  async preview(row,request){
    const {markers,site,tags,swatches}=row,time=point(row,request.time);
    if(row.video)await this.library.timing(row);
    const other=this.hits.find(h=>h.row.key===row.key&&Math.abs(h.time-time)<.002)?.other||[];
    let poster=row.thumbnail,url=row.url;
    if(row.page){
      poster=(await this.paint.image(row,0,1720)).image;
      url='';
    }else if(row.video){
      const card=tile(row,time);
      poster=await this.library.thumb({key:row.key,n:card.n});
    }else if(row.thumbnail&&(row.previewOnly||['heic','heif','tif','tiff'].includes(row.ext))){
      row.previewOnly=true;url=row.thumbnail;
    }
    return {item:tile(row,time,request.end),tags,labels:tags,palette:swatches,site,markers,other,
      times:row.times,poster,url,source:!!row.link};
  }
  async strip(row,request){
    const start=point(row,request.time),end=Math.min(row.duration,request.end);
    if(!row.video||!(end>start))throw new Error('请先截取一段视频。');
    const fixed=validSamples(row,request);
    const n=Math.min(Math.max(2,Math.floor(request.count)||4),12);
    const player=await this.paint.open(row);
    try{
      const presentation=await this.library.timing(row);
      const samples=[];
      if(fixed.length)samples.push(...fixed.map(time=>({time})));
      else{
        const count=request.even?n:n*4+1;
        for(let i=0;i<count;i++){
          const time=start+(end-start)*(i+.5)/count;
          const snapped=Math.max(start,nextTime(presentation,row,time,0));
          if(samples.length&&snapped-samples.at(-1).time<Math.min(.001,row.step/3))continue;
          if(request.even)samples.push({time:snapped});
          else{
            await player.seek(snapped);
            const frame=player.draw(28);
            const data=frame.getContext('2d').getImageData(0,0,frame.width,frame.height).data;
            samples.push({time:snapped,data});
          }
        }
      }
      const chosen=fixed.length||request.even?samples:changingFrames(samples,n);
      const slices=[];
      for(const {time} of chosen){
        await player.seek(time);
        slices.push({time,image:player.draw(680).toDataURL('image/jpeg',.91)});
      }
      if(slices.length<2)throw new Error('片段太短，请拉长选区。');
      return {slices};
    }finally{player.close();}
  }
  async raster(row,request){
    const samples=validSamples(row,request);
    if(samples.length)return this.paint.sheet(samples.map(time=>({row,time})),row.title);
    return this.paint.read(row,point(row,request.time),row.page?3000:8192);
  }
  async copy(canvas){
    await this.paint.copy(canvas);
    return {width:canvas.width,height:canvas.height};
  }
  async export(parts,directory){
    if(!path.isAbsolute(directory))throw new Error('请先选择导出位置。');
    const folder=await fs.realpath(directory);
    if(folder.split(path.sep).some(name=>name.toLowerCase().endsWith('.library'))||!(await fs.stat(folder)).isDirectory())
      throw new Error('请选择 Eagle 资源库以外的文件夹。');
    const bundle=await fs.mkdtemp(path.join(folder,'Reelmap-'));
    const credits=['# Reelmap'];
    for(const [i,part] of parts.entries()){
      const row=part.row;
      const n=String(i+1).padStart(3,'0'),name=n+'.png';
      const image=await this.raster(row,part);
      credits.push('## '+n,'!['+n+']('+name+')',credit(row,part).text);
      await fs.writeFile(path.join(bundle,name),bytes(image),{flag:'wx',mode:0o600});
      if(part.moments?.length){
        const sub=path.join(bundle,n);
        await fs.mkdir(sub,{mode:0o700});
        for(const [j,t] of part.moments.entries()){
          const frame=await this.paint.read(row,t,8192);
          const file=String(j+1).padStart(2,'0')+'-'+seconds(t).replace(/:/g,'-')+'.png';
          await fs.writeFile(path.join(sub,file),bytes(frame),{flag:'wx',mode:0o600});
        }
      }
    }
    await fs.writeFile(path.join(bundle,'出处.md'),credits.join('\n\n')+'\n',{flag:'wx',mode:0o600});
    return {name:path.basename(bundle),count:parts.length};
  }
  async topics(prompts){
    const rows=this.library.items.filter(m=>m.frames.length&&m.page<=1);
    if(!rows.length||this.library.busy)return {ids:[],scores:[]};
    const step=Math.ceil(rows.length/2048);
    const sample=rows.filter((_,i)=>i%step===0);
    const scores=[];
    for(const phrase of prompts.slice(0,8)){
      if(this.library.closed||this.library.busy)return {ids:[],scores:[]};
      const v=await this.model.text(phrase.slice(0,96));
      scores.push(sample.map(m=>Math.round(100000*similarity(v,m.frames[Math.floor(m.frames.length/2)].vector))));
    }
    return {ids:sample.map(m=>m.id),scores};
  }
  async rpc(op,request={}){
    const library=this.library;
    if(library.closed)throw new Error('检索已关闭。');
    switch(op){
      case 'begin':return library.load();
      case 'refresh':return library.refresh();
      case 'stop':library.stop();return {stopped:true};
      case 'facets':return library.facets();
      case 'topics':return this.topics(request.topics);
      case 'find':{
        const seq=++this.sequence;
        const hits=await find(library.items,request,this.model,this.ref,()=>seq===this.sequence);
        if(this.sequence!==seq)throw new Error('查询已更新。');
        this.hits=hits;this.revision++;
        return this.page();
      }
      case 'more':return this.page(request.offset);
      case 'reference':return this.reference(request);
      case 'thumbs':return {images:await mapLimit(request.thumbs||[],4,x=>library.thumb(x))};
      case 'contact':case 'export':{
        if(!request.chosen?.length)throw new Error('请先选择画面。');
        const parts=await mapLimit(request.chosen,4,async p=>({...p,row:await library.get(p)}));
        if(op==='export')return this.export(parts,request.directory);
        return this.copy(await this.paint.sheet(parts,'Reelmap'));
      }
    }
    const row=await library.get(request);
    switch(op){
      case 'preview':return this.preview(row,request);
      case 'strip':return this.strip(row,request);
      case 'step':return {time:nextTime(await library.timing(row),row,point(row,request.time),request.steps)};
      case 'frame':return this.paint.image(row,point(row,request.time),request.quality==='high'?1800:780);
      case 'copy':return this.copy(await this.raster(row,request));
      default:throw new Error('无法识别这项操作。');
    }
  }
}
module.exports={Service,changingFrames,validSamples,credit,referenceURL};
