'use strict';
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {pathToFileURL}=require('node:url');
const {createHash,randomUUID}=require('node:crypto');
const images=new Set(['jpg','jpeg','png','avif','webp','heic','heif','tif','tiff','bmp','gif','svg']);
const videos=new Set(['mp4','mov','m4v','webm','ogv','mkv','mpg','mpeg','3gp']);
const digest=s=>createHash('sha256').update(s).digest('hex');
const nameOf=s=>String(s||'').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,450);
const list=x=>Array.isArray(x)?x.filter(n=>typeof n==='string'):[];
const regular=async file=>{
  const info=await fsp.lstat(file);
  if(!info.isFile()||info.isSymbolicLink()||!info.size)throw new Error('无法读取原件。');
  return info;
};
const stampOf=async file=>{
  const info=await regular(file);
  return info.size+'-'+Math.round(info.mtimeMs*1000);
};
async function readJSON(file,limit=16*1024*1024){
  if((await regular(file)).size>limit)throw new Error('记录过大，无法读取。');
  return JSON.parse(await fsp.readFile(file,'utf8'));
}
function webLink(s){
  try{
    const url=new URL(s);
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return '';
    const id=url.pathname.split('/').filter(Boolean).at(-1);
    if((url.hostname==='xiaohongshu.com'||url.hostname==='www.xiaohongshu.com')&&/^[a-f0-9]{24}$/i.test(id))
      return 'https://www.xiaohongshu.com/explore/'+id;
    // Keep only the public route and, on YouTube, its video identifier.
    const video=['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(url.hostname)&&
      url.pathname==='/watch'?url.searchParams.get('v'):'';
    url.hash='';url.search='';
    if(video&&/^[A-Za-z0-9_-]{11}$/.test(video))url.searchParams.set('v',video);
    return url.href;
  }catch{return '';}
}
function locations(folders){
  if(!Array.isArray(folders))throw new Error('无法读取 Eagle 文件夹列表。');
  const visible=new Map(),blocked=new Set();
  const visit=(children,parent,parts,hide)=>{
    for(const folder of children){
      const name=nameOf(folder.name),id=folder.id;
      if(!id||!name)continue;
      const locked=hide||!!folder.password||folder.isLocked===true;
      const names=parts.concat(name);
      if(!locked)visible.set(id,{id,parent,name,path:names.join(' / ')});
      else blocked.add(id);
      if(Array.isArray(folder.children))visit(folder.children,id,names,locked);
    }
  };
  visit(folders,'',[],false);
  for(const id of blocked)visible.delete(id);
  return visible;
}
function markerList(comments,duration){
  return (comments||[]).filter(m=>Number.isFinite(m?.duration)&&m.duration>=0&&m.duration<=duration)
    .map(m=>({time:m.duration,text:String(m.annotation||'').slice(0,12000)})).sort((a,b)=>a.time-b.time);
}
async function mapLimit(items,n,operation){
  const results=new Array(items.length);
  let next=0;
  await Promise.all(Array.from({length:Math.min(n,items.length)},async()=>{
    for(;;){const i=next++;if(i>=items.length)return;results[i]=await operation(items[i],i);}
  }));
  return results;
}
async function scan(root,alive=()=>true){
  if(!path.isAbsolute(root)||!root.toLowerCase().endsWith('.library'))throw new Error('请打开一个 Eagle 资源库。');
  const base=await fsp.realpath(root);
  const folderMap=locations((await readJSON(path.join(base,'metadata.json'),64*1024*1024)).folders);
  const dir=path.join(base,'images');
  if(!(await fsp.lstat(dir)).isDirectory())throw new Error('无法读取 Eagle 原件目录。');
  const entries=await fsp.readdir(dir,{withFileTypes:true});
  const issues=[];
  const found=await mapLimit(entries,8,async entry=>{
    if(!alive()||!entry.isDirectory()||!/^[-_a-zA-Z0-9]{1,100}\.info$/.test(entry.name))return;
    const folder=path.join(dir,entry.name);
    let title='';
    try{
      const meta=await readJSON(path.join(folder,'metadata.json'));
      const {id}=meta;
      if(id+'.info'!==entry.name||meta.isDeleted||meta.isLocked||meta.password)return;
      if(meta.folders!=null&&(!Array.isArray(meta.folders)||meta.folders.some(k=>!folderMap.has(k))))return;
      const folders=list(meta.folders),ext=String(meta.ext||'').toLowerCase();
      const kind=videos.has(ext)?'video':images.has(ext)?'still':ext==='pdf'?'pdf':'';
      if(!kind)return;
      const name=nameOf(meta.name);
      title=name.replace(/_[a-f0-9]{24}_\d{1,4}$/i,'').trim()||name||id;
      const files=(await fsp.readdir(folder,{withFileTypes:true})).filter(e=>e.isFile()&&!e.name.startsWith('.')).map(e=>e.name);
      const thumb=files.find(n=>/_thumbnail\.(png|jpe?g|webp)$/i.test(n));
      const originals=files.filter(n=>path.extname(n).toLowerCase()==='.'+ext&&n!==thumb);
      // Only use real directory entries, never an editable name as a path.
      const file=originals.find(n=>path.parse(n).name===meta.name)||(originals.length===1?originals[0]:null);
      if(!file){issues.push({title,reason:'无法确定原件的位置'});return;}
      const original=path.join(folder,file),stamp=await stampOf(original);
      const url=pathToFileURL(original).href,thumbnail=thumb?pathToFileURL(path.join(folder,thumb)).href:'';
      const note=String(meta.annotation||'').slice(0,12000);
      const by=nameOf(note.match(/^(?:作者|author)\s*[：:]\s*(.+?)\s*$/im)?.[1]);
      const link=webLink(meta.url),site=link?new URL(link).hostname:'';
      const colors=(Array.isArray(meta.palettes)?meta.palettes:[]).filter(p=>p?.color?.length===3&&
        Array.isArray(p.color)&&p.color.every(n=>Number.isInteger(n)&&n>=0&&n<=255)).slice(0,16);
      const duration=kind==='video'?Math.max(0,Number(meta.duration)||0):0;
      const comments=Array.isArray(meta.comments)?meta.comments:[];
      const markers=kind==='video'?markerList(comments,duration):[];
      const tags=list(meta.tags);
      const annotation=[note,...comments.map(m=>String(m?.annotation||''))].join('\n').trim().slice(0,24000);
      return {id,key:id,kind,name,title,by,link,site,tags,folders,paths:folders.map(k=>folderMap.get(k).path),
        stamp,original,url,thumbnail,ext,annotation,noted:!!annotation||comments.length>0,markers,
        video:kind==='video',duration,added:Number(meta.importedAt||meta.modificationTime||meta.btime||0)/1000,
        w:Math.max(0,Number(meta.resolutionWidth||meta.width)||0),h:Math.max(0,Number(meta.resolutionHeight||meta.height)||0),
        step:1/Math.min(240,Math.max(1,Number(meta.fps)||30)),verifiedFPS:!!meta.fps,star:Number(meta.star)||0,
        palette:colors.filter(p=>Number(p.ratio)>=5).map(p=>p.color),swatches:colors.slice(0,6).map(p=>p.color),
        frames:[],times:[0],page:0,pageCount:0};
    }catch{issues.push({title:title||'素材记录',reason:'记录或原件暂时无法读取'});}
  });
  if(!alive())throw new Error('资源库已关闭。');
  return {root:base,items:found.filter(Boolean).sort((a,b)=>b.added-a.added||a.id.localeCompare(b.id)),folders:[...folderMap.values()],issues};
}
function cacheBase(){
  const user=process.platform==='win32'?(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local')):
    process.platform==='darwin'?path.join(os.homedir(),'Library','Caches'):path.join(os.homedir(),'.cache');
  return path.join(user,'Reelmap','SigLIP2-224-v1');
}
function pack(vector){
  let peak=0;
  for(const v of vector)peak=Math.max(peak,Math.abs(v));
  const scale=peak?127/peak:0;
  const bytes=Int8Array.from(vector,v=>Math.round(v*scale));
  return Buffer.from(bytes.buffer).toString('base64');
}
function unpack(base64,length){
  const raw=Buffer.from(base64,'base64');
  if(raw.length!==length)throw new Error('无效的本地索引。');
  const array=new Int8Array(raw.buffer,raw.byteOffset,raw.length);
  let norm=0;
  for(const x of array)norm+=x*x;
  return {array,weight:norm?1/Math.sqrt(norm):0};
}
function compress(frame){
  return {t:frame.t,vector:pack(frame.vector),layout:pack(frame.layout),palette:pack(frame.palette)};
}
function expand(f){
  if(!Number.isFinite(f.t)||f.t<0)throw new Error('时间码无效。');
  return {t:f.t,vector:unpack(f.vector,768),layout:unpack(f.layout,64),palette:unpack(f.palette,64)};
}
class Cache {
  constructor(root,base=cacheBase()){
    this.dir=path.join(base,digest(root));
  }
  filename(row,key='json'){return path.join(this.dir,digest(row.key+' '+row.stamp)+'.'+key);}
  thumbnail(row,frame){return this.filename(row,Math.round(frame.t*1000000)+'.jpg');}
  async prepare(){
    await fsp.mkdir(this.dir,{recursive:true,mode:0o700});
    if(!(await fsp.lstat(this.dir)).isDirectory())throw new Error('无法打开本地索引目录。');
  }
  async read(row){
    try{
      const data=await readJSON(this.filename(row),2*1024*1024);
      if(data.stamp!==row.stamp||!data.frames.length||data.frames.length>256)return;
      const frames=data.frames.map(expand);
      if(frames.some((f,i)=>i&&frames[i-1].t>=f.t))return;
      row.frames=frames;row.times=frames.map(x=>x.t);row.complete=!!data.complete;row.previewOnly=!!data.previewOnly;
      if(data.duration>0&&Number.isFinite(data.duration))row.duration=data.duration;
      if(data.step>=1/240&&data.step<=1&&data.verifiedFPS){row.step=data.step;row.verifiedFPS=true;}
      if(data.w>0&&data.h>0){row.w=data.w;row.h=data.h;}
    }catch{/* A changed asset or incomplete write is safe to re-index. */}
  }
  async write(file,bytes){
    const temp=file+'.'+randomUUID()+'.part';
    try{
      await fsp.writeFile(temp,bytes,{flag:'wx',mode:0o600});
      await fsp.rename(temp,file);
    }finally{await fsp.unlink(temp).catch(()=>{});}
  }
  async commit(row,frames,complete){
    const {stamp,duration,step,w,h,verifiedFPS}=row;
    const values=frames.slice().sort((a,b)=>a.t-b.t);
    const result={stamp,duration,step,w,h,verifiedFPS,complete,previewOnly:!!row.previewOnly,frames:values};
    await this.write(this.filename(row),JSON.stringify(result));
    row.frames=values.map(expand);row.times=row.frames.map(f=>f.t);row.complete=complete;
  }
  // Delete strictly this plugin's own obsolete hashes after a successful scan.
  async prune(items){
    const valid=new Set(items.map(row=>digest(row.key+' '+row.stamp)));
    for(const name of await fsp.readdir(this.dir)){
      if(/^[a-f0-9]{64}\.(?:\d+\.jpg|json)$/.test(name)&&!valid.has(name.slice(0,64)))
        await fsp.unlink(path.join(this.dir,name)).catch(()=>{});
    }
  }
}
module.exports={Cache,scan,stampOf,mapLimit,locations,compress,pack,unpack,webLink,markerList};
