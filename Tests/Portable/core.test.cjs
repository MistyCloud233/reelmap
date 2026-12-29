'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const fs=require('node:fs/promises');
const path=require('node:path');
const {terms,analyze}=require('../../Eagle/vocabulary.js');
const {Cache,scan,webLink,pack,unpack,compress,markerList}=require('../../Eagle/engine/library.cjs');
const {sampleTimes}=require('../../Eagle/engine/indexer.cjs');
const {find,seconds,similarity,diversify,sequence,tile,embedding}=require('../../Eagle/engine/query.cjs');
const {changingFrames,credit,validSamples,Service}=require('../../Eagle/engine/service.cjs');
const {visual,fit}=require('../../Eagle/engine/paint.cjs');
const {nextTime}=require('../../Eagle/engine/timing.cjs');

function record(id='F1',fields={}){
  return {id,key:id,star:0,kind:'still',tags:[],name:id,title:id,by:'',link:'',folders:[],paths:[],site:'',
    added:0,markers:[],annotation:'',duration:0,w:800,h:600,video:false,frames:[],times:[0],...fields};
}
const clip=()=>record('film',{kind:'video',video:true,step:.04,duration:10,times:[.15,1.79,3.41,6.12,9.85]});
const unit=(i=0,n=768)=>{const a=new Float32Array(n);a[i]=1;return a;};
const vector=i=>({vector:unpack(pack(unit(i)),768)});
test('every glossary entry matches its canonical name and has useful cues',()=>{
  for(const term of terms){
    const match=analyze(term.name);
    assert.ok(match?.matches.includes(term),term.name);
    assert.ok(match.cue.prompt&&match.cue.visual&&match.cue.anchors.length,term.name);
    if(term.history)assert.equal(new URL(term.address).protocol,'https:');
  }
  assert.ok(terms.filter(x=>x.history).length>=18);
});
test('compounds, qualifiers, alternate spellings and traditional Chinese',()=>{
  const {cue}=analyze('黑白瑞士风格海报');
  assert.match(cue.prompt,/black and white/);
  assert.match(cue.prompt,/poster/);
  assert.match(cue.visual,/modular grid/);
  assert.equal(analyze('瑞士風格').matches[0],analyze('Swiss Style').matches[0]);
  assert.equal(analyze('总平面图').matches.length,1);
  assert.equal(analyze('总平面图').matches[0].name,'总平面图');
  assert.equal(analyze('留白 书籍跨页').matches.length,2);
  assert.equal(analyze('BAUHAUS').matches[0].name,'包豪斯');
  assert.equal(analyze('手在翻书'),null);
  assert.equal(analyze('瑞士的山'),null);
  assert.equal(analyze('不要波普艺术'),null);
  assert.equal(analyze('Bauhausian'),null);
});
test('literal switch bypasses expansion',async()=>{
  const asks=[],model={text:async s=>{asks.push(s);return unit();}};
  await embedding(model,'包豪斯',analyze('包豪斯').cue,false);
  assert.deepEqual(asks,['包豪斯']);
  await embedding(model,'包豪斯',analyze('包豪斯').cue,true);
  assert.equal(asks.length,4);
});
test('timecodes round across minute and hour boundaries',()=>{
  assert.equal(seconds(59.999),'01:00.00');
  assert.equal(seconds(3600.124),'01:00:00.12');
  assert.equal(nextTime([0,.016,.058,.103],clip(),.058,1),.103);
  assert.equal(nextTime([0,.016,.058,.103],clip(),.059,-1),.016);
  assert.equal(nextTime([0,.016,.058,.103],clip(),0,-1),0);
});
test('time order, gap and different endpoints are enforced',()=>{
  const row=clip();
  const good=sequence(row,[0,1,0,0,0],[0,0,1,0,0],2);
  assert.deepEqual([good.time,good.end],[1.79,3.41]);
  assert.equal(sequence(row,[0,1,0,0,0],[0,0,1,0,0],1),null);
  const stamps=tile(row,1.60,3.4);
  assert.equal(stamps.n,1);assert.equal(stamps.endN,2);
  assert.equal(stamps.time,1.6);
});
test('words match tags, filenames, domains, folders and exact comment time',async()=>{
  const target=clip();
  Object.assign(target,{tags:['书籍','Design'],paths:['视觉 / 编辑'],site:'example.org',annotation:'页边细节',
    markers:[{time:1.21,text:'页边细节'}]});
  for(const query of ['书籍 design','example.org','编辑','film','页边细节']){
    const result=await find([record('other'),target],{mode:'words',query});
    assert.equal(result.length,1);
    if(query==='页边细节')assert.equal(result[0].time,1.21);
  }
  const result=await find([target],{mode:'words',query:'新标注',notes:{film:[{duration:5.35,annotation:'新标注'}]}});
  assert.equal(result[0].time,5.35);
  assert.equal((await find([target],{mode:'words',ids:[],query:'film'})).length,0);
});
test('rating, age, pixels, names and lengths reorder actual rows',async()=>{
  const rows=[record('X2',{added:100,star:3,w:40,duration:18}),record('X1',{added:200,star:2,w:20,duration:10})];
  for(const [sort,key] of Object.entries({old:'X2',new:'X1',rating:'X2',pixels:'X2',name:'X1',short:'X1',long:'X2'}))
    assert.equal((await find(rows,{sort}))[0].row.id,key);
  assert.equal((await find(rows,{sort:'rating',ratings:{X1:5}}))[0].row.id,'X1');
});
test('diversity moves repeats below other sources without deleting work',()=>{
  const rows=Array.from({length:12},(_,i)=>({row:record('img'+i,{link:i<8?'repeated':'source'+i})}));
  const values=diversify(rows);
  assert.equal(values.length,rows.length);assert.equal(values[2].row.id,'img8');
});
test('semantic ordering excludes a reference and caps only ranked retrieval',async()=>{
  const rows=Array.from({length:192},(_,i)=>record('A'+i,{frames:[vector(i===150?1:0)]}));
  assert.equal((await find(rows,{})).length,192);
  const result=await find(rows,{mode:'scene',query:'subject'},{text:()=>unit(1)});
  assert.equal(result[0].row.id,'A150');assert.equal(result.length,180);
  assert.ok(!(await find(rows,{mode:'reference'},null,{key:'A150',vector:unit(1)})).some(x=>x.row.id==='A150'));
});
test('normalized cache vectors and spatial signatures',()=>{
  const x=Float32Array.from({length:768},(_,i)=>Math.sin(i/37));
  const n=Math.hypot(...x);
  assert.ok(similarity(x.map(v=>v/n),unpack(pack(x),768))>.999);
  assert.throws(()=>unpack('YQ==',768));
  const rgba=new Uint8Array(224*224*4);
  for(let i=0;i<224*224;i++)rgba[4*i+(i%224>111?2:0)]=255;
  const data=visual(rgba);
  assert.equal(data.layout.length,64);
  assert.ok(data.layout[0]>0&&data.layout[7]<0);
  assert.ok(data.palette[48]>0&&data.palette[3]>0);
  assert.deepEqual(fit(800,400,320),[320,160]);
});
test('video sampling is incremental and bounded',()=>{
  for(const duration of [.01,.17,1,8,36,7200]){
    const row={...clip(),duration};
    const sample=sampleTimes(row),quick=sampleTimes(row,true);
    assert.ok(sample.length<=96&&sample.includes(quick[0]));
    assert.ok(sample.every((t,i)=>t>=0&&t<duration&&(!i||t>sample[i-1])));
  }
  const frames=Array.from({length:17},(_,i)=>({time:i,data:[i<7?0:120]}));
  const chosen=changingFrames(frames,4);
  assert.ok(chosen.some(f=>f.time===7));
  assert.equal(new Set(chosen).size,4);
  assert.throws(()=>validSamples(clip(),{sample:[4,2]}));
});
test('exported credits remove tracking, secrets, rich text and invalid time marks',()=>{
  assert.equal(webLink('javascript:void(0)'),'');
  assert.equal(webLink('file:///some/path'),'');
  assert.equal(webLink('https://someone@example.org/private'),'');
  assert.equal(webLink('https://www.youtube.com/watch?v=aA01_345-67&key=hidden#private'),'https://www.youtube.com/watch?v=aA01_345-67');
  const row={...clip(),link:webLink('https://example.org/design?share=private#x'),title:'[paper]<tag>'};
  const out=credit(row,{time:1.25,moments:[1,3],note:'<script>one</script>'});
  assert.match(out.text,/example\.org\/design/);
  assert.doesNotMatch(out.text,/share=|private|<script>/);
  assert.equal(out.url,'eagle://item/film');
  assert.equal(markerList([{duration:-1},{duration:11},{duration:3.25}],10).length,1);
});
async function workspace(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'reelmap-test-'));
  t.after(()=>fs.rm(dir,{force:true,recursive:true}));
  const root=path.join(dir,'test.library');
  const images=path.join(root,'images');
  await fs.mkdir(images,{recursive:true});
  await fs.writeFile(path.join(root,'metadata.json'),JSON.stringify({folders:[
    {id:'visible',name:'Example'},{id:'locked',name:'Locked',password:'yes',children:[{id:'child',name:'Child'}]}]}));
  async function add(id,fields={}){
    const folder=path.join(images,id+'.info');
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder,'test.png'),'synthetic');
    await fs.writeFile(path.join(folder,'metadata.json'),JSON.stringify({id,ext:'png',name:'test',folders:['visible'],...fields}));
    return folder;
  }
  return {dir,root,images,add};
}
test('scan skips locked descendants, unknown folders, deleted items and symlinks',async t=>{
  const {root,add}=await workspace(t);
  await add('OK',{tags:['Print'],star:4,palettes:[{color:[255,0,0],ratio:60}],url:'https://example.test/print'});
  await add('MULTI',{folders:['child','visible']});await add('DELETED',{isDeleted:true});
  await add('UNKNOWN',{folders:['new']});
  if(process.platform!=='win32'){
    const folder=await add('SYMLINK');
    await fs.unlink(path.join(folder,'test.png'));await fs.symlink(path.join(root,'metadata.json'),path.join(folder,'test.png'));
  }
  const lib=await scan(root);
  assert.deepEqual(lib.items.map(x=>x.id),['OK']);
  assert.equal(lib.items[0].star,4);
  assert.deepEqual(lib.items[0].palette,[[255,0,0]]);
  assert.equal(lib.folders.length,1);
  assert.equal(lib.items[0].site,'example.test');
});
test('cache is isolated, resumable and invalidated by original file changes',async t=>{
  const {dir,root,add}=await workspace(t);
  await add('TEST');
  const [row]=(await scan(root)).items;
  const cache=new Cache(root,path.join(dir,'cache'));await cache.prepare();
  await cache.commit(row,[compress({t:0,vector:unit(),layout:unit(1,64),palette:unit(2,64)})],true);
  const [loaded]=(await scan(root)).items;
  await cache.read(loaded);assert.equal(loaded.frames.length,1);
  await fs.appendFile(row.original,'new');
  const [updated]=(await scan(root)).items;await cache.read(updated);
  assert.equal(updated.frames.length,0);
  assert.notEqual(cache.filename(row),new Cache('other',dir).filename(row));
});
test('exports refuse library folders and changed originals',async t=>{
  const {dir,root,images,add}=await workspace(t);await add('TEST');
  const service=new Service({root,cacheBase:dir,model:{stop(){}},paint:{stop(){}},emit(){}});
  await service.rpc('begin');
  const {items}=await service.rpc('find');
  await assert.rejects(()=>service.rpc('export',{directory:images,chosen:items}),/资源库/);
  await fs.appendFile(path.join(images,'TEST.info','test.png'),'new');
  await assert.rejects(()=>service.rpc('preview',items[0]),/替换/);
  service.stop();await assert.rejects(()=>service.rpc('find'),/关闭/);
});
const ideas=require('../../Eagle/suggestions.js');
test('recommendations follow the current selection and count each original only once',()=>{
  const rows=Array.from({length:12},(_,i)=>({id:String(i),tags:[i<8?'书籍设计':'摄影棚','来源-示例','媒介-静态'],kind:i<8?'still':'video'}));
  rows.push(...Array(50).fill({id:'8',tags:['不可重复计数'],kind:'video'}));
  const first=ideas.recommend(rows);
  assert.equal(first[0].q,'书籍装帧');
  assert.ok(!first.some(x=>x.q==='书籍设计'),'semantic duplicates collapse to the canonical term');
  assert.deepEqual(ideas.recommend(rows,{ids:['9','10']}).map(m=>m.q),['摄影棚']);
  assert.doesNotMatch(JSON.stringify(first),/不可重复计数|示例|静态/);
  assert.deepEqual(ideas.recommend(rows,{ids:[]}),[]);
});
test('visual evidence can surface an untagged topic without writing metadata',()=>{
  const rows=Array.from({length:6},(_,i)=>({id:String(i),kind:'still',title:'',tags:[]}));
  const visual=ideas.visualLeaders(rows.map(r=>r.id),[[90,88,80,92,77,96],[5,10,8,7,6,4],[4,9,12,5,9,8]]);
  assert.deepEqual(ideas.recommend(rows,{visual}).map(x=>x.q),['字体海报']);
  assert.ok(rows.every(r=>!r.tags.length));
  assert.equal(ideas.visualLeaders(['a'],[[1],[1],[1]]).size,0);
});
test('history validates, normalizes, deduplicates and bounds local queries',()=>{
  let history=[];
  for(let i=0;i<40;i++)history=ideas.append(history,ideas.entry('scene','example '+i));
  history=ideas.append(history,ideas.entry('scene','Example 36'));
  assert.equal(history[0].q,'Example 36');
  assert.equal(history.filter(x=>x.q.toLowerCase()==='example 36').length,1);
  assert.equal(history.length,24);
  assert.equal(ideas.entry('sequence','before',''),null);
  assert.equal(ideas.entry('scene',' '),null);
  assert.equal(ideas.entry('reference','image'),null);
  assert.equal(ideas.entry('scene','a'.repeat(151)),null);
  assert.ok(ideas.entry('sequence','甲','乙'));
});
