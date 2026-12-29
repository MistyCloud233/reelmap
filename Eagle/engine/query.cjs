'use strict';
const normalize=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const basic=[
  ['手在翻书/用手翻书/翻书的手/手指翻页/翻书/翻页/手在翻页','hands turning the pages of a book'],
  ['翻开的书/摊开的书/摊开的书本/打开的书页/打开的书/打开的书本/书摊开','open book showing two pages'],
  ['闭合的书/合上的书/合上的书本/书合着','closed book with its cover facing the viewer'],
  ['城市街道/街景','photograph of a city street'],['室内空间/室内','interior of a room'],
  ['海报/招贴','graphic poster'],['书籍/书本/书','book'],['建筑','architecture'],
  ['城市','city'],['夜景','night scene'],['人像','portrait photograph'],['室外','outdoor photograph'],
  ['红色/纯红色','solid red'],['蓝色/纯蓝色','solid blue'],['绿色/纯绿色','solid green'],['黄色/纯黄色','solid yellow'],
  ['白色/纯白色','solid white'],['黑色/纯黑色','solid black'],['黑白','black and white photograph']
];
const common=new Map(basic.flatMap(([key,val])=>key.split('/').map(t=>[t,val])));
function combine(parts){
  const target=new Float32Array(768);
  for(const [array,weight] of parts)for(let i=0;i<array.length;i++)target[i]+=array[i]*weight;
  const norm=Math.hypot(...target)||1;
  return target.map(x=>x/norm);
}
async function embedding(model,text,cue,assisted){
  if(!text)return null;
  const original=await model.text(text);
  if(!assisted)return original;
  const prompt=cue?.prompt||common.get(normalize(text));
  if(!prompt)return original;
  const subject=await model.text(prompt);
  if(!cue?.visual||cue.visual===prompt)return combine([[original,.32],[subject,.68]]);
  const layout=await model.text(cue.visual);
  return combine([[original,.25],[subject,.43],[layout,.32]]);
}
function similarity(query,{array,weight}){
  if(!query||!array||query.length!==array.length)return 0;
  let total=0;
  for(let i=0;i<array.length;i++)total+=query[i]*array[i];
  return total*weight;
}
function compare(frame,ref,style){
  const topic=similarity(ref.vector,frame.vector);
  if(style==='layout')return .75*similarity(ref.layout,frame.layout)+.25*topic;
  if(style==='color')return .82*similarity(ref.palette,frame.palette)+.18*topic;
  return topic;
}
function point(row,time){
  return row.video?Math.min(Math.max(0,Number(time)||0),Math.max(0,row.duration-.001)):0;
}
function closest(times,t){
  let i=0;
  for(let j=1;j<times.length;j++)if(Math.abs(times[j]-t)<Math.abs(times[i]-t))i=j;
  return i;
}
function tile(row,time=0,end=0){
  const {id,key,stamp,title,by,video,w,h,duration,step,times,star,page,pageCount}=row;
  time=point(row,time);
  end=video&&end>time?Math.min(duration,end):0;
  return {key,id,stamp,title,by,video,page,pageCount,previewOnly:!!row.previewOnly,ratio:w&&h?w/h:1,size:w&&h?w+' × '+h:row.ext.toUpperCase(),
    duration,step,star,time,end,n:closest(times,time),endN:end?closest(times,end): -1,
    label:video?seconds(time):'',estimatedFPS:video&&!row.verifiedFPS};
}
function seconds(t){
  const units=Math.round((Number(t)||0)*100),s=Math.floor(units/100),hour=Math.floor(s/3600);
  const p=n=>String(n).padStart(2,'0');
  return (hour?p(hour)+':':'')+p(Math.floor(s/60)%60)+':'+p(s%60)+'.'+p(units%100);
}
function fields(row){
  return row.fields??=[normalize(row.name),normalize([row.by,...row.tags,...row.paths,row.site].join('\n')),normalize(row.annotation)];
}
function literal(row,terms,fresh=[]){
  const values=fields(row).slice();
  if(fresh.length)values.push(normalize(fresh.map(m=>m.annotation).join(' ')));
  let score=0;
  for(const term of terms){
    const i=values.findIndex(value=>value.includes(term));
    if(i===-1)return null;
    score+=Math.max(1,3-i);
  }
  const mark=[...fresh.map(m=>({time:m.duration,text:m.annotation})),...row.markers].find(mark=>terms.length&&terms.every(term=>normalize(mark.text).includes(term)));
  return {row,score:score+(mark?1:0),time:mark?.time??row.times[Math.floor(row.times.length/4)]};
}
function sequence(row,first,last,gap){
  let high=-Infinity,t,e;
  for(let i=0;i<first.length-1;i++){
    for(let j=i+1;j<last.length;j++){
      if(row.times[j]-row.times[i]>gap+.001)break;
      const gain=(first[i]-first[j]+last[j]-last[i])*.12;
      const score=(first[i]+last[j])*.38+Math.min(first[i],last[j])*.24+gain;
      if(score>high){high=score;t=row.times[i];e=row.times[j];}
    }
  }
  return Number.isFinite(high)?{row,score:high,time:t,end:e}:null;
}
function bestFrame(row,values){
  const order=Array.from(values.keys()).sort((a,b)=>values[b]-values[a]);
  const n=order[0],time=row.times[n],score=values[n],other=[];
  const gap=Math.min(5.5,Math.max(.72,row.duration*.055));
  for(const k of order.slice(1)){
    if(other.length===4||values[k]<score-.04)break;
    if([time,...other].every(t=>Math.abs(t-row.times[k])>gap))other.push(row.times[k]);
  }
  return {row,time,score,other};
}
function diversify(hits){
  const counts=new Map(),first=[],rest=[];
  for(const item of hits){
    const r=item.row;
    const group=r.link||normalize(r.title).replace(/[_-]\d{1,4}$/,'')||r.id;
    const n=(counts.get(group)||0)+1;
    counts.set(group,n);
    if(n<=2&&first.length<32)first.push(item);else rest.push(item);
  }
  return first.concat(rest);
}
const byScore=(a,b)=>b.score-a.score||b.row.added-a.row.added;
async function find(items,request,model,example,stillCurrent=()=>true){
  const {mode,sort,style,query='',scope,ratings={}}=request;
  const ids=request.ids?new Set(request.ids):null;
  const pool=items.filter(m=>(!ids||ids.has(m.id))&&(!scope||scope==='all'||scope===m.kind));
  const reference=mode==='reference'?example:null;
  const pair=mode==='sequence';
  const semantic=mode!=='words'&&!!(query||reference);
  const terms=query.trim().split(/\s+/).filter(Boolean).map(normalize);
  const assisted=request.assist!==false;
  const anchors=assisted?[...(request.cue?.anchors||[]),...(request.secondCue?.anchors||[])].map(normalize):[];
  let first,last;
  if(semantic&&pool.some(m=>m.frames.length)){
    first=await embedding(model,query,request.cue,assisted);
    if(pair)last=await embedding(model,request.after,request.secondCue,assisted);
  }
  const hits=[];
  let stride=0;
  for(const row of pool){
    if(!stillCurrent())throw new Error('查询已更新。');
    if(row.key===reference?.key)continue;
    if((++stride%360)===0)await new Promise(done=>setTimeout(done,0));
    let hit;
    if(!semantic)hit=literal(row,terms,request.notes?.[row.id]);
    else if(row.frames.length){
      const a=row.frames.map(f=>{
        const value=similarity(first,f.vector);
        if(!reference)return value;
        const byImage=compare(f,reference,style);
        return first ? .5*byImage+1.2*value : byImage;
      });
      hit=pair?sequence(row,a,row.frames.map(f=>similarity(last,f.vector)),Number(request.gap)||6):bestFrame(row,a);
      if(hit&&anchors.length&&anchors.some(t=>fields(row).slice(0,2).some(field=>field.includes(t))))hit.score+=.042;
    }
    if(hit)hits.push(hit);
  }
  hits.sort(byScore);
  let matches=semantic?hits.slice(0,180):hits;
  if(sort==='diverse'&&semantic)matches=diversify(matches);
  const by={
    old:(a,b)=>a.added-b.added,new:(a,b)=>b.added-a.added,name:(a,b)=>a.title.localeCompare(b.title,'zh-CN',{numeric:true}),
    rating:(a,b)=>(ratings[b.id]??b.star)-(ratings[a.id]??a.star),pixels:(a,b)=>b.w*b.h-a.w*a.h,
    short:(a,b)=>a.duration-b.duration,long:(a,b)=>b.duration-a.duration
  }[sort];
  if(by)matches.sort((a,b)=>by(a.row,b.row));
  return matches;
}
module.exports={find,tile,seconds,point,sequence,embedding,similarity,closest,compare,diversify};
