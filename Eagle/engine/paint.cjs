'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {seconds}=require('./query.cjs');
function fit(w,h,cap){
  const ratio=Math.min(1,cap/Math.max(1,w,h),Math.sqrt(24000000/Math.max(1,w*h)));
  return [Math.max(1,Math.round(w*ratio)),Math.max(1,Math.round(h*ratio))];
}
function unit(array){
  const volume=Math.hypot(...array)||1;
  return array.map(v=>v/volume);
}
function visual(rgba){
  const layout=new Float32Array(64),palette=new Float32Array(64);
  for(let y=0;y<224;y+=2)for(let x=0;x<224;x+=2){
    const n=(y*224+x)*4,r=rgba[n],g=rgba[n+1],b=rgba[n+2];
    layout[(y/28|0)*8+(x/28|0)]+=r*.2126+g*.7152+b*.0722;
    palette[(r>>6)*16+(g>>6)*4+(b>>6)]++;
  }
  const mean=layout.reduce((n,v)=>n+v,0)/64;
  return {layout:unit(layout.map(n=>n-mean)),palette:unit(palette.map(n=>Math.sqrt(n)))};
}
const bytes=(canvas,type='image/png',quality=.92)=>Buffer.from(canvas.toDataURL(type,quality).split(',')[1],'base64');
function event(media,name,action,ms=12000){
  return new Promise((resolve,reject)=>{
    const fail=()=>{clean();reject(new Error('当前 Eagle 无法解码这份素材。'));};
    const ok=()=>{clean();resolve();};
    const clean=()=>{
      clearTimeout(timer);media.removeEventListener(name,ok);media.removeEventListener('error',fail);
    };
    const timer=setTimeout(fail,ms);
    media.addEventListener(name,ok);media.addEventListener('error',fail);
    try{action();}catch{fail();}
  });
}
class Paint{
  constructor(view,eagle){
    this.view=view;this.eagle=eagle;this.pdf=null;this.closed=false;this.handles=new Set();
  }
  canvas(w,h,background='#fff'){
    const canvas=this.view.document.createElement('canvas');
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(background){ctx.fillStyle=background;ctx.fillRect(0,0,w,h);}
    ctx.imageSmoothingQuality='high';
    return ctx;
  }
  async loadPDF(row){
    if(this.closed)throw new Error('检索已关闭。');
    const key=row.id+row.stamp;
    if(this.pdf?.key===key)return this.pdf.task;
    const previous=this.pdf;
    const task=(async()=>{
      const stats=await fs.stat(row.original);
      if(stats.size>384*1024*1024)throw new Error('PDF 文件较大，请在 Eagle 中打开。');
      return this.view.reelmapPDF(await fs.readFile(row.original),file=>fs.readFile(path.join(__dirname,'../runtime',file)));
    })();
    this.pdf={key,task};
    if(previous)previous.task.then(doc=>{if(!doc.__reelmapUse)doc.destroy();else doc.__reelmapOld=true;}).catch(()=>{});
    return task;
  }
  async pages(row){
    const doc=await this.loadPDF(row);
    return doc.numPages;
  }
  async pageCanvas(row,cap){
    const doc=await this.loadPDF(row);
    doc.__reelmapUse=(doc.__reelmapUse||0)+1;
    let page,timer,task;
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>{reject(new Error('PDF 页面渲染超时。'));task?.cancel();},20000);
    });
    try{
      page=await Promise.race([doc.getPage(row.page||1),timeout]);
      const base=page.getViewport({scale:1});
      const max=Math.max(base.width,base.height);
      if(!Number.isFinite(max)||max<1)throw new Error('无法读取 PDF 页面大小。');
      const viewport=page.getViewport({scale:cap/max});
      const ctx=this.canvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
      task=page.render({canvasContext:ctx,viewport});
      await Promise.race([task.promise,timeout]);
      return ctx.canvas;
    }finally{
      clearTimeout(timer);page?.cleanup();
      if(--doc.__reelmapUse===0&&doc.__reelmapOld)await doc.destroy();
    }
  }
  async open(row,cap=2048){
    if(this.closed)throw new Error('检索已关闭。');
    let src,alternate=false;
    const video=row.video;
    if(video){
      src=this.view.document.createElement('video');
      src.preload='auto';src.playsInline=true;src.muted=true;
      try{await event(src,'loadeddata',()=>{src.src=row.url;src.load();});}
      catch(e){src.removeAttribute('src');src.load();throw e;}
      if(Number.isFinite(src.duration)&&src.duration>0)row.duration=src.duration;
      if(!row.duration)throw new Error('视频时长不可用。');
    }else if(row.kind==='pdf')src=await this.pageCanvas(row,cap);
    else{
      src=this.view.document.createElement('img');
      try{await event(src,'load',()=>{src.src=row.url;});}
      catch(e){
        if(!row.thumbnail)throw e;
        await event(src,'load',()=>{src.src=row.thumbnail;});
        alternate=true;row.previewOnly=true;
      }
    }
    const w=video?src.videoWidth:src.naturalWidth||src.width,h=video?src.videoHeight:src.naturalHeight||src.height;
    if(!w||!h)throw new Error('没有可用画面。');
    if(!alternate&&row.kind!=='pdf'||!row.w||!row.h){row.w=w;row.h=h;}
    const seek=async time=>{
      if(this.closed)throw new Error('检索已关闭。');
      if(!video)return;
      const target=Math.min(row.duration-.0001,Math.max(0,time+.00001));
      if(Math.abs(src.currentTime-target)<.00005&&src.readyState>=2)return;
      await event(src,'seeked',()=>{src.currentTime=target;});
    };
    const draw=(max,opaque=true)=>{
      const [width,height]=fit(w,h,max),ctx=this.canvas(width,height,opaque?'#fff':null);
      ctx.drawImage(src,0,0,width,height);
      return ctx.canvas;
    };
    const features=()=>{
      const ctx=this.canvas(224,224);
      ctx.drawImage(src,0,0,224,224);
      const rgba=ctx.getImageData(0,0,224,224).data;
      return {rgba,...visual(rgba)};
    };
    const close=()=>{
      if(!this.handles.delete(close))return;
      if(video){src.pause();src.removeAttribute('src');src.load();}
      else if(src.tagName==='IMG')src.removeAttribute('src');
    };
    this.handles.add(close);
    if(this.closed){close();throw new Error('检索已关闭。');}
    return {w,h,seek,draw,features,close};
  }
  async read(row,t,cap=1440){
    const opened=await this.open(row,cap);
    try{await opened.seek(t);return opened.draw(cap,false);}
    finally{opened.close();}
  }
  async image(row,t,cap){
    const frame=await this.read(row,t,cap);
    return {time:t,image:frame.toDataURL('image/png')};
  }
  async copy(canvas){
    try{
      const native=this.view.nativeImage||this.view.require?.('electron')?.nativeImage;
      if(native&&this.eagle.clipboard?.writeImage){
        const payload=native.createFromBuffer(bytes(canvas));
        if(payload.isEmpty())throw new Error('剪贴板无法读取图片。');
        await this.eagle.clipboard.writeImage(payload);
        return;
      }
    }catch{/* The browser clipboard is available in some sandboxed builds. */}
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob||!this.view.navigator.clipboard?.write)throw new Error('无法写入剪贴板，可以选中后导出。');
    await this.view.navigator.clipboard.write([new this.view.ClipboardItem({'image/png':blob})]);
  }
  async sheet(parts,title){
    const count=parts.length;
    if(!count||count>48)throw new Error('一张拼图可以放 1 至 48 格。');
    const cols=count<=2?count:count<=4?2:count<=9?3:count<=20?4:6;
    const cell=count>20?420:count>9?570:720;
    const height=Math.round(cell*.72),gap=22,foot=70,top=82;
    const ctx=this.canvas((cell+gap)*cols+gap,top+(height+foot+gap)*Math.ceil(count/cols)+6,'#fafaf8');
    ctx.font='600 30px system-ui';ctx.fillStyle='#161618';
    ctx.fillText(title,22,52,ctx.canvas.width-46);
    for(const [i,part] of parts.entries()){
      const row=part.row;
      const x=gap+(i%cols)*(cell+gap),y=top+Math.floor(i/cols)*(height+foot+gap);
      const frame=await this.read(row,part.time||0,cell*2);
      const scale=Math.min(cell/frame.width,height/frame.height),w=frame.width*scale,h=frame.height*scale;
      ctx.fillStyle='#efefec';ctx.fillRect(x,y,cell,height);
      ctx.drawImage(frame,x+(cell-w)/2,y+(height-h)/2,w,h);
      const label=row.video?seconds(part.time)+(part.end?' – '+seconds(part.end):''):row.page?'第 '+row.page+' 页':'';
      ctx.font='600 20px system-ui';ctx.fillStyle='#25252a';
      ctx.fillText([String(i+1).padStart(2,'0'),label,part.note||row.title].filter(Boolean).join('   '),x,y+height+30,cell);
      ctx.font='17px system-ui';ctx.fillStyle='#595960';
      ctx.fillText([part.note?row.title:'',row.by,row.site].filter(Boolean).join('   '),x,y+height+57,cell);
    }
    return ctx.canvas;
  }
  stop(){
    this.closed=true;
    for(const close of this.handles)close();
    this.pdf?.task.then(doc=>doc.destroy()).catch(()=>{});
    this.pdf=null;
  }
}
module.exports={Paint,visual,fit,bytes};
