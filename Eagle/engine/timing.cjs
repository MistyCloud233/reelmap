'use strict';
// Read only enough of the MP4 container to recover the actual presentation
// timestamps. The renderer continues to use the codec included with Eagle.
const fs=require('node:fs');
const path=require('node:path');
const packaged=path.resolve(__dirname,'../runtime/mp4box.all.cjs');
async function presentation(row){
  if(!row.video||!['mov','mp4','m4v','3gp'].includes(row.ext))return null;
  const {createFile}=fs.existsSync(packaged)?require(packaged):require('mp4box');
  const stream=await fs.promises.open(row.original,'r');
  try{
    const {size}=await stream.stat(),mp4=createFile(false);
    let ready=null,broken=false,cursor=0;
    mp4.onReady=info=>{ready=info;};
    mp4.onError=()=>{broken=true;};
    for(let i=0;i<48&&!broken&&!ready&&cursor<size;i++){
      const data=new ArrayBuffer(Math.min(256*1024,size-cursor));
      const {bytesRead}=await stream.read(new Uint8Array(data),0,data.byteLength,cursor);
      if(!bytesRead)break;
      const part=bytesRead===data.byteLength?data:data.slice(0,bytesRead);
      part.fileStart=cursor;
      const next=mp4.appendBuffer(part);
      cursor=next>cursor?next:cursor+bytesRead;
    }
    const track=ready?.videoTracks?.[0];
    if(!track||!track.timescale||track.nb_samples>800000)return null;
    const samples=mp4.getTrackById(track.id)?.samples;
    if(!samples?.length)return null;
    const sorted=samples.map(s=>s.cts/track.timescale).filter(Number.isFinite).sort((a,b)=>a-b);
    if(sorted.length<2)return null;
    const origin=sorted[0],times=sorted.map(t=>t-origin).filter((t,i,a)=>!i||t>a[i-1]);
    const step=times.at(-1)/(times.length-1);
    if(!(step>=1/240&&step<=1))return null;
    if(row.duration&&Math.abs(times.at(-1)+step-row.duration)>Math.max(1.5,row.duration*.04))return null;
    row.step=step;row.verifiedFPS=true;
    return times;
  }finally{await stream.close();}
}
function nextTime(times,row,t,steps){
  const end=Math.max(0,row.duration-.001);
  if(!times?.length)return Math.max(0,Math.min(end,t+row.step*steps));
  let a=0,b=times.length-1;
  while(a<b){
    const mid=Math.floor((a+b+1)/2);
    if(times[mid]<=t+.0001)a=mid;else b=mid-1;
  }
  const index=Math.min(times.length-1,Math.max(0,a+steps));
  return Math.min(end,times[index]);
}
module.exports={presentation,nextTime};
