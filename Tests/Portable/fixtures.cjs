'use strict';
// Original geometric fixtures for offline acceptance tests and screenshots.
// Each poster is constructed only from text, paths and simple shapes.
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const images=[
  ['Form in Motion','e84730','161615','ede7da','Motion',0],
  ['Offset','eceae1','191917','2255bb','Offset',1],
  ['Radius','1b1c1e','ffc02e','eeeee7','Radius',2],
  ['Paper Works','98b6e4','142b5f','f4e9dc','Paper',3],
  ['Field Studies','eff0dd','23551f','9db843','Field',4],
  ['Signal','203bbd','eeebdb','fe5a36','Signal',5],
  ['Two Parts','f2ede2','e64d34','201f1e','Two Parts',2],
  ['Assembly','f6c738','121212','ededdd','Assembly',1],
  ['Negative Space','252427','e7e4db','cb95e5','Space',4],
  ['Fold','d2e96c','121b16','f8f4de','Folds',3],
  ['Transit','df5131','fff6db','292526','Transit',5],
  ['Volumes','38312e','dfdbd5','d7753a','Volume',0],
  ['Studio Notes','e2e0d4','182e28','799684','Studio',3],
  ['Structure','d0c6f5','2c2063','ed5432','Grid',1],
  ['Distance','182d52','a3d3ec','efebd9','Distance',4]
];
const paints=images.map(([,bg,fg,accent])=>[bg,fg,accent].map(hex=>hex.match(/../g).map(x=>parseInt(x,16))));
function draw(i){
  const [title,back,text,detail,word,kind]=images[i],bg='#'+back,fg='#'+text,pop='#'+detail;
  const group=(n,fn)=>Array.from({length:n},(_,k)=>fn(k)).join('');
  const id=String(i+1).padStart(2,'0');
  const rect=(x,y,w,h,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'"/>';
  const circle=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
  const type=(x,y,size,s,c=fg,weight=600,spacing=-.045*size)=>'<text x="'+x+'" y="'+y+'" font-family="Arial, sans-serif" font-size="'+size+'" letter-spacing="'+spacing+'" font-weight="'+weight+'" fill="'+c+'">'+s+'</text>';
  const rotate=(angle,x,y,body)=>'<g transform="rotate('+angle+' '+x+' '+y+')">'+body+'</g>';
  const path=(d,c)=>'<path d="'+d+'" fill="'+c+'"/>';
  const art=[
    ()=>rotate(-19,300,400,group(7,k=>rect(65,210+59*k,480,27+k*2,fg)))+circle(415,328,116,pop)+circle(415,328,48,bg),
    ()=>group(9,k=>group(6,j=>rect(39+j*89,190+k*50,80,42,(k+j)%5===1?pop:fg))),
    ()=>circle(300,426,264,pop)+group(12,k=>rotate(15*k,300,426,rect(293,160,14,532,fg)))+circle(300,426,96,bg)+circle(300,426,26,fg),
    ()=>group(8,k=>path('M42 '+(176+k*41)+' L385 '+(245+k*41)+' L558 '+(172+k*41)+' V'+(282+k*41)+' L385 '+(355+k*41)+' L42 '+(286+k*41)+'Z',k%2?pop:fg)),
    ()=>group(5,k=>circle(148+82*k,295+64*k,120,k%2?pop:fg))+group(4,k=>circle(148+82*k,295+64*k,22,bg)),
    ()=>group(7,k=>rotate(-32,300,420,rect(59+k*73,250+(k%2)*72,39,302,k===4?pop:fg)))
  ][kind]();
  return '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="820" viewBox="0 0 600 820">'+
    rect(0,0,600,820,bg)+type(33,112,Math.min(111,890/word.length),word)+type(497,54,24,'/'+id,fg,500,0)+
    rect(39,136,521,3,fg)+art+rect(39,722,521,3,fg)+type(38,762,22,title)+type(38,790,17,'FORM STUDIES',fg,500,1)+
    type(420,762,21,'2026',fg,500)+type(420,790,17,'SERIES 1',fg,500,1)+'</svg>';
}
async function create(w,dir){
  const root=path.join(dir,'Gallery.library'),frames=path.join(dir,'art');
  fs.mkdirSync(frames,{recursive:true});fs.mkdirSync(path.join(root,'images'),{recursive:true});
  const send=js=>w.webContents.executeJavaScript(js);
  fs.writeFileSync(path.join(root,'metadata.json'),JSON.stringify({folders:[
    {id:'design',name:'平面设计',children:[{id:'print',name:'印刷品',children:[{id:'poster',name:'海报'}]},{id:'editorial',name:'书籍'}]},
    {id:'video',name:'动态设计'}, {id:'privacy',name:'隐藏',password:'locked',children:[{id:'secret',name:'内部'}]}
  ]}));
  const date=Date.now()-60000;
  function add(id,filename,content,props){
    const folder=path.join(root,'images',id+'.info');fs.mkdirSync(folder);
    const name=path.parse(filename).name,ext=path.extname(filename).slice(1);
    fs.writeFileSync(path.join(folder,filename),content);
    fs.writeFileSync(path.join(folder,'metadata.json'),JSON.stringify({id,name,ext,folders:['poster'],tags:['海报','几何图形'],star:0,
      modificationTime:date,width:600,height:820,annotation:'',isDeleted:false,...props}));
  }
  for(const [i,[title]] of images.entries()){
    const data=await send('(async()=>{const img=new Image();img.src='+JSON.stringify('data:image/svg+xml;base64,'+Buffer.from(draw(i)).toString('base64'))+';await img.decode();const c=document.createElement("canvas");c.width=600;c.height=820;c.getContext("2d").drawImage(img,0,0);return c.toDataURL("image/png").split(",")[1]})()');
    const png=Buffer.from(data,'base64');
    fs.writeFileSync(path.join(frames,i+'.png'),png);
    add('PRINT'+i,title+'.png',png,{tags:['海报',i%2?'网格':'几何图形',i%3?'印刷':'瑞士风格'],
      modificationTime:date-i*5000,annotation:i?'':'海报以倾斜线条和圆形表现运动。',star:i===0?4:i%4,folders:[i%6===3?'editorial':'poster'],
      url:'https://example.org/prints/'+i+'?tracking=skip',palettes:paints[i].map((color,n)=>({color,ratio:[60,25,15][n]}))});
    if(!i){
      add('LOCKED1','Unavailable.png',png,{folders:['secret','poster']});
      add('DELETED','Removed.png',png,{isDeleted:true});
    }
  }
  const chapters=[0,5,4,7];
  let contents='';
  for(const i of chapters)contents+='file '+i+'.png\nduration 1.12\n';
  fs.writeFileSync(path.join(frames,'motion.txt'),contents+'file 7.png\n');
  cp.execFileSync('ffmpeg',['-loglevel','error','-y','-f','concat','-safe','1','-i','motion.txt','-vf','fps=25,scale=600:820',
      '-t','4.48','-an','-vcodec','libx264','-pix_fmt','yuv420p','-movflags','+faststart','motion.mp4'],{cwd:frames});
  const film=fs.readFileSync(path.join(frames,'motion.mp4'));
  add('FILM','Four Prints.mp4',film,{duration:4.48,folders:['video'],tags:['动态图形','海报'],comments:[{duration:1.6,annotation:'蓝色画面切入'}],modificationTime:date-4000});
  fs.copyFileSync(path.join(frames,'0.png'),path.join(root,'images/FILM.info/Four Prints_thumbnail.png'));
  const paper=await w.webContents.printToPDF({printBackground:true,preferCSSPageSize:true});
  add('PAGES','Exhibition Notes.pdf',paper,{folders:['editorial'],tags:['展览','字体'],modificationTime:date-88000});
  return root;
}
module.exports={create};
