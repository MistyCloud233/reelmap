'use strict';
// Runs only local test code in a disposable headless Chromium process.
// The mock Eagle SDK supplies the current library and selection. Everything
// after the SDK call, including Swift search and rendering, is production code.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const cp=require('node:child_process');
const os=require('node:os');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const project=path.resolve(__dirname,'../..');
const out=process.env.REELMAP_BROWSER_PROBE;
const binary=process.env.REELMAP_QA_ENGINE;
if(!out||!binary||!path.isAbsolute(out)||!path.isAbsolute(binary)||!path.basename(out).endsWith('.noindex')) throw Error('Run through Tools/plugin-test.sh');
const root=process.env.REELMAP_LIBRARY;
if(!root||!path.isAbsolute(root)) throw Error('Set REELMAP_LIBRARY to a test .library folder.');
const support=process.env.REELMAP_SUPPORT||path.join(os.homedir(),'Library/Application Support/Reelmap');
const scratch=fs.mkdtempSync(path.join(out,'instance-'));
const saved=path.join(scratch,'local');
const plugin=path.join(scratch,'plugin');
fs.mkdirSync(saved,{mode:0o700});
fs.cpSync(path.join(project,'Eagle'),plugin,{recursive:true});
if(fs.existsSync(path.join(support,'Unreadable.json'))) fs.copyFileSync(path.join(support,'Unreadable.json'),path.join(saved,'Unreadable.json'));
fs.writeFileSync(path.join(saved,'Sources.json'),JSON.stringify([root]));
let page,browser,worker,lastSelected,pinned=false,copiedFile,copied,errors=[],traffic=[],fixtureID;
const hooks={},callbacks={};
const bridge=fs.readFileSync(path.join(plugin,'bridge.js'),'utf8');
const meta=new Map();
const lastWrites=[],openedLinks=[];
function mockItem(id){
  if(!meta.has(id))meta.set(id,{star:0,comments:[],tags:['<img>'],annotation:'SDK 备注 <script>',importedAt:Date.now()});
  const raw=meta.get(id);
  return {...raw,id,filePath:path.join(scratch,'fixture.mov'),open(){lastSelected=id;},async save(){raw.star=this.star;lastWrites.push({id,star:this.star});},
    async addComment(mark){raw.comments.push(mark);lastWrites.push({id,mark});}};
}
const host={
  library:{path:root},
  item:{
    getSelected:async()=>fixtureID?[{id:fixtureID,name:'书籍',ext:'mp4'}]:[],
    getById:async id=>mockItem(id),
    get:async args=>{assert.deepEqual(Array.from(args.folders),['demo']);return fixtureID?[{id:fixtureID}]:[];}
  },
  dialog:{async showOpenDialog(){return {canceled:false,filePaths:[scratch]};}},
  shell:{openExternal:url=>{assert.ok(url.startsWith('https://'));openedLinks.push(url);}},
  folder:{getSelected:async()=>[{id:'demo',name:'示例'}]},
  window:{isAlwaysOnTop:async()=>pinned,setAlwaysOnTop:async value=>{pinned=value;}},
  clipboard:{writeText:async text=>{copied=text;},copyFiles:async items=>{copiedFile=items[0];}}
};
for(const name of ['PluginCreate','PluginRun','PluginShow','LibraryChanged','PluginHide','PluginBeforeExit']) host['on'+name]=handler=>{hooks[name]=handler;};
const emulation={
  Buffer,console,URL,process:{platform:'darwin',arch:'arm64'},eagle:host,clearTimeout,setTimeout,document:{hidden:false,addEventListener:(key,action)=>{callbacks[key]=action;}},
  require(name) {
    if(name==='fs') return {existsSync:()=>true};
    if(name==='path'||name==='crypto'||name==='url')return require(name);
    if(name==='readline') return require('node:readline');
    if(name==='child_process') return {
      spawn(file,args,opts){
        assert.ok(file.endsWith('engine/apple/ReelmapEngine'));
        worker=cp.spawn(binary,args,{...opts,env:{...process.env,REELMAP_TEST_DIR:saved,REELMAP_TEST_MODELS:path.join(project,'.local/Models')}});
        return worker;
      },
    };
    throw Error('Unexpected module '+name);
  },
  window:{addEventListener:(key,action)=>{callbacks[key]=action;}}
};
vm.runInNewContext(bridge,emulation);
const lens=emulation.window.lens;
const event=(name,...args)=>page.evaluate(({name,args})=>window.testReceive(name,...args),{name,args}).catch(e=>errors.push(e.message));
lens.attach({connecting:same=>event('connecting',same),suspended:()=>event('suspended'),ready:(data,context)=>event('ready',data,context),focus:()=>event('focus'),error:e=>event('error',e),event:e=>event('event',e)});
fs.writeFileSync(path.join(plugin,'bridge.js'),[
  "window.lens={};",
  "for(const key of ['rpc','selection','scope','reveal','copyOriginal','putText','details','rate','comment','exportItems','floatWindow','source']) window.lens[key]=(...args)=>window.testBridge(key,args);",
  "window.lens.attach=actions=>{window.testReceive=(key,...args)=>actions[key]?.(...args)};"
].join('\n'));
const wait=(ms=150)=>page.waitForTimeout(ms);
const check=(condition,msg)=>{assert.ok(condition,msg);console.log('PASS',msg);};
const until=async(fn,label,timeout=25000)=>{
  try {await page.waitForFunction(fn,null,{timeout});}
  catch(e) {throw Error('Timeout '+label+' '+await page.evaluate(()=>[document.querySelector('#introText')?.textContent,document.querySelector('#empty p')?.textContent,document.querySelector('#toast')?.textContent,document.querySelector('#meta h1')?.textContent].join(', ')));}
};
async function settled() {
  await until(()=>document.querySelector('#scroll').getAttribute('aria-busy')==='false' && !document.querySelector('#viewer').hidden,'load results');
  await until(()=>document.querySelector('#grid img[src]') && (document.querySelector('#movie').readyState>=2||!document.querySelector('#decode').hidden||!window.playerDesk.item?.video),'preview');
  await wait(220);
}
async function shot(name) {
  await wait(220);
  await page.screenshot({path:path.join(out,name+'.png')});
}
async function press(selector) {await page.locator(selector).first().click();}
async function checkBounds(tag) {
  const issues=await page.evaluate(()=>{
    const checks=['.top','footer','#filters','#advancedForm','#actions','#rangeTools','#meta','#trim','#sheet','#bookbar','#swap'];
    return checks.filter(key=>{const x=document.querySelector(key);return x && x.clientWidth>0&&x.scrollWidth>x.clientWidth+1;});
  });
  check(!issues.length,tag+' layout '+issues.join(','));
}
async function run() {
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--allow-file-access-from-files','--disable-background-networking']});
  page=await browser.newPage({viewport:{width:1250,height:786},colorScheme:'dark',deviceScaleFactor:1});
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE',e.message);});
  page.on('console',m=>{if(m.type()==='error') {console.error('CONSOLE',m.text().slice(0,250));errors.push(m.text().slice(0,100));}});
  page.on('request',r=>{if(/^https?:/.test(r.url())) errors.push('Unexpected internet request');});
  await page.exposeFunction('testBridge',async(method,args)=>{
    if(method==='rpc') traffic.push(args[0]);
    return await lens[method](...args);
  });
  await page.goto(pathToFileURL(path.join(plugin,'index.html')).href);
  await hooks.PluginCreate({path:plugin});
  await until(()=>document.querySelector('#intro').hidden,'plugin ready');
  await page.fill('#query','手在翻书');
  await settled();
  await shot('scene');
  check(await page.evaluate(()=>!!filters.querySelector('#order')&&!document.querySelector('#info')&&status!==null&&
    !document.querySelector('#filter').textContent.trim()&&document.querySelector('footer #interpretation')),'only one help control and compact toolbar');
  await page.locator('#query').press('Enter');await settled();
  await press('#query');await shot('suggestions');
  check(await page.evaluate(()=>!suggestions.hidden&&historyList.textContent.includes('手在翻书')),'query history on focus');
  await page.keyboard.press('Escape');
  check(await page.evaluate(()=>suggestions.hidden&&query.value==='手在翻书'),'escape dismisses without clearing query');
  await page.locator('#query').blur();
  const start=await page.inputValue('#density');
  await press('#enlarge');check(Number(await page.inputValue('#density'))>Number(start),'increase thumbnail size');
  await press('#shrink');check(await page.inputValue('#density')===start,'restore thumbnail size');
  await until(()=>reelmapSuggestions.evidence>0,'local semantic recommendations',45000);
  check(await page.evaluate(()=>reelmapSuggestions.evidence<=2048),'visual topics use bounded samples');
  const item=await page.evaluate(()=>window.playerDesk.item);
  fixtureID=item.id;
  check(item.video&&item.time>=0,'Eagle catalog and semantic search');
  check(await page.locator('#movie').isVisible(),'Chromium decoded original');
  await checkBounds('Standard');
  await press('#play');
  await until(()=>!document.querySelector('#movie').paused,'play');
  await wait(270);await press('#play');
  const before=await page.locator('#movie').evaluate(v=>v.currentTime);
  check(before>item.time+.08,'play and pause');
  await page.keyboard.press('ArrowRight');await wait(400);
  const after=await page.locator('#movie').evaluate(v=>v.currentTime);
  check(after>before&&after-before<item.step*2.1,'next presentation timestamp');
  check(!lastWrites.length,'preview never changes any Eagle fields');
  await press('#rate');await press('#stars button:nth-child(4)');
  await until(()=>document.querySelector('#rate').dataset.star==='4','rating stored');
  check(meta.get(item.id).star===4,'explicit 4-star rating through SDK');
  await press('#filter');await page.selectOption('#rating','-1');await press('#applyFilters');await settled();
  check(await page.evaluate(()=>!Array.from({length:jj.gallery.length},(_,i)=>jj.gallery.at(i).id).includes(Object.keys(picks.ratings).find(id=>picks.ratings[id]===4))),'exclude rated originals');
  await press('#filter');await page.selectOption('#rating','4');
  await shot('advanced');
  await press('#applyFilters');await settled();
  check(await page.locator('.tile').count()===1,'minimum rating filters in current library');
  await press('.clearTags');await settled();
  await press('#rate');await press('#unrate');
  await until(()=>document.querySelector('#rate').dataset.star==='','remove rating');
  check(!meta.get(item.id).star,'explicit zero rating through SDK');
  await press('#commands');await press('#annotate');
  await page.fill('#editNote','隔离测试 <b>时间标注</b>');await press('#saveEdit');
  await until(()=>document.querySelector('.timeNote')?.textContent.includes('时间标注'),'timestamp');
  await shot('metadata');
  const split=await page.locator('#metaDivider').boundingBox();
  const infoHeight=()=>page.locator('#metadata').evaluate(x=>x.clientHeight);
  const beforeHeight=await infoHeight();
  await page.mouse.move(split.x+split.width/2,split.y+5);await page.mouse.down();
  await page.mouse.move(split.x+split.width/2,split.y-75,{steps:6});await page.mouse.up();await wait(110);
  const grown=await infoHeight();
  check(grown>beforeHeight+65,'metadata divider changes the panel height');
  await press('#meta .by');await press('#meta .by');await wait(110);
  check(Math.abs(await infoHeight()-grown)<2,'metadata size persists after hiding');
  await page.locator('#metaDivider').dblclick();await wait(150);
  check(await infoHeight()===beforeHeight,'double click restores automatic sizing');
  check(await page.locator('#metadata b,#metadata img,#metadata script').count()===0,'metadata rendered as plain text');
  await press('#forward');await wait(240);await press('.timeNote');
  await wait(300);
  check(Math.abs(await page.evaluate(()=>playerDesk.time)-meta.get(item.id).comments[0].duration)<.08,'jump to original timestamp');
  await press('#commands');await press('#sourceFields');
  if(await page.locator('#metadata').isVisible())await press('#meta .by');
  await press('#cut');
  await checkBounds('Cut');
  await press('#split');
  await until(()=>document.querySelectorAll('.slice').length>=2,'get strip');
  await shot('strip');
  const visibleFrames=()=>page.locator('.slice').evaluateAll(list=>list.length>=2&&list.every(cell=>{
    const image=cell.querySelector('img');
    return image?.complete && image.naturalWidth>0 && image.offsetHeight>=85 && cell.offsetHeight>=85 &&
      image.offsetWidth>=104 && Math.abs(image.offsetHeight-cell.offsetHeight)<=2;
  }));
  check(await visibleFrames(),'four uncropped stills fill the split pane');
  await page.selectOption('#count','6');
  await until(()=>document.querySelectorAll('.slice').length===6,'strip count');
  await press('[data-division=even]');
  await until(()=>document.querySelectorAll('.slice').length===6,'strip division');
  await press('.slice:nth-child(3)');
  await press('#forward');await wait(300);await press('#replace');
  await until(()=>document.querySelector('#toast').textContent.includes('替换'),'replace frame');
  await press('#copyStrip');
  await until(()=>document.querySelector('#toast').textContent.includes('已复制分镜图'),'copy sheet');
  await press('#saveStrip');
  await until(()=>window.picks.count===1,'save strip');
  await shot('six');
  check(await visibleFrames(),'six readable storyboard images');
  await page.setViewportSize({width:888,height:604});await page.selectOption('#count','12');
  await until(()=>document.querySelectorAll('.slice').length===12,'twelve selected stills');
  await shot('twelve');
  check(await visibleFrames(),'small window stills retain readable size');
  await checkBounds('Twelve stills');
  await page.setViewportSize({width:1250,height:786});
  await press('#leaveStrip');await press('#pin');
  await wait(120);check(pinned,'pin plugin window via SDK');
  await press('#commands');await press('#copyPath');await wait(100);
  check(copied===path.join(scratch,'fixture.mov'),'copy path to original');
  await press('#commands');await press('#copyFile');await wait(100);
  check(copiedFile===copied,'copy original with SDK');
  await press('#reveal');await wait(100);check(lastSelected===item.id,'SDK reveal source ID');
  await press('#book');await settled();await shot('board');
  await press('#manage');
  await until(()=>document.querySelector('#toast').textContent.includes('已导出'),'export');
  const dir=fs.readdirSync(scratch).find(x=>x.startsWith('Reelmap'));
  check(dir&&fs.existsSync(path.join(scratch,dir,'出处.md')),'export selection with source');
  await press('#split');await until(()=>document.querySelectorAll('.slice').length===6,'saved strip restore');
  const savedFrames=await page.evaluate(()=>picks.results().items[0].moments);
  check(!fs.existsSync(path.join(saved,'Boards.json')),'selection never creates a second collection');
  check(savedFrames.length===6&&savedFrames.every((n,i)=>i===0||n>savedFrames[i-1]),'temporary selection retains sorted frames');
  const originalTimes=await page.locator('.slice b').allTextContents();
  await hooks.PluginHide();await wait(750);await callbacks.focus();
  await until(()=>!document.querySelector('#strip').hidden&&document.querySelectorAll('.slice').length===6,'restore strip after suspend');
  assert.deepEqual(await page.locator('.slice b').allTextContents(),originalTimes);
  console.log('PASS identical saved exposures after resume');
  await press('#leaveStrip');
  await press('#commands');await press('#writeNote');
  await page.fill('#editNote','分镜测试 <p>保留文字</p>');
  await press('#saveEdit');
  await until(()=>document.querySelector('#note').textContent.includes('分镜测试'),'write caption');
  check(await page.locator('#note p').count()===0,'caption is untrusted plain text');
  check(await page.locator('#note').isVisible(),'show export note');
  await press('#leaveBook');await settled();
  if(await page.locator('#clearRange').isVisible()) await press('#clearRange');
  await press('#similar');await until(()=>!document.querySelector('#ref').hidden,'similar enabled');await settled();
  await press('[data-style=layout]');await settled();
  await page.fill('#query','白底红字');await settled();
  check((await page.evaluate(()=>playerDesk.item.key))!==item.key,'exclude seed in reference search');
  await shot('similar');
  await page.setViewportSize({width:888,height:604});await page.emulateMedia({colorScheme:'light'});
  await wait(250);await checkBounds('Narrow reference');await shot('small');
  await press('#removeRef');await settled();
  await press('[data-mode=sequence]');
  await press('#query');await press('#examplesList button');await settled();
  const passage=await page.evaluate(()=>playerDesk.item);
  check(passage.video&&passage.end>passage.time&&passage.end-passage.time<=6.01,'paired example selects an interval');
  await press('#pin');await wait(120);
  check(!pinned&&await page.evaluate(()=>playerDesk.hasRange),'unpin keeps the selected interval');
  await page.fill('#query','合上的书');await page.fill('#after','打开的书页');await settled();
  check(await page.evaluate(()=>playerDesk.item.end>playerDesk.item.time&&playerDesk.item.end-playerDesk.item.time<=6.01),'time-ordered pair');
  await checkBounds('Narrow time range');await shot('pair');
  await press('[data-mode=words]');await page.fill('#query','隔离测试');await settled();
  check(await page.evaluate(()=>Math.abs(playerDesk.time-picks.notes[playerDesk.item.id][0].duration)<.01),'new comment searchable at original timestamp');
  await page.fill('#query',item.by||item.title);await settled();
  check(await page.evaluate(()=>playerDesk.item.by||playerDesk.item.title)===(item.by||item.title),'literal search');
  await page.fill('#query','');await settled();
  await page.selectOption('#where','selection');await settled();
  check(await page.locator('.tile').count()===1,'selected item scope');
  await page.selectOption('#where','folder');await settled();
  check(await page.locator('.tile').count()===1,'selected folder scope');
  await page.selectOption('#where','all');await settled();
  await press('[data-kind=pdf]');await settled();
  await page.fill('#page','12');await page.locator('#page').press('Enter');
  await until(()=>playerDesk.item?.page===12,'PDF page');
  await shot('pdf');
  await press('#nextPage');await until(()=>playerDesk.item?.page===13,'next page');
  await press('#filter');await checkBounds('Narrow options');
  await shot('advanced-small');await press('#cancelFilter');
  await press('#status');await shot('about');
  check(await page.evaluate(()=>!shortcuts.open&&numbers.hidden&&about.clientHeight<285),'compact index summary');
  check(await page.evaluate(()=>!document.getElementById("legacy") && !window.picks.restore),'no archive control or restore action');
  const opened=openedLinks.length;
  await page.locator('#authorLink').focus();await page.keyboard.press('Enter');
  await wait(120);
  check(openedLinks.length===opened+1&&openedLinks.at(-1)==='https://github.com/MistyCloud233'&&await page.locator('#about').isVisible(),'profile link via keyboard leaves help open');
  await press('#summary');await press('#shortcuts summary');await shot('expanded');
  check(await page.evaluate(()=>!numbers.hidden&&shortcuts.open),'statistics and keys on demand');
  await press('#hideInfo');
  await press('[data-kind=all]');await settled();
  await press('#filter');
  await press('#folderList input');await press('#tagList input');
  await press('#formatList button');await press('#colors button');
  await page.selectOption('#tagLogic','none');
  await page.fill('#minDuration','20');await page.fill('#maxDuration','4');
  check(await page.isDisabled('#applyFilters'),'invalid durations block filtering');
  await press('#clearFilters');
  await press('#formatList button[data-ext=mp4]');await press('#applyFilters');await settled();
  check(await page.evaluate(()=>playerDesk.item.video),'format filter');
  await press('.clearTags');await settled();
  await page.selectOption('#order','name');await settled();
  const firstByName=await page.evaluate(()=>playerDesk.item.key);
  await page.selectOption('#order','new');await settled();
  check(await page.evaluate(()=>playerDesk.item.key)!==firstByName,'actual reordering by name and date');
  await press('[data-mode=scene]');await page.fill('#query','黑白瑞士风格海报');await settled();
  await press('#explain');check((await page.locator('#conceptBody').textContent()).includes('Poster House'),'design history source');
  await shot('history');await press('#closeConcept');
  await press('#assistToggle');await settled();
  check((await page.locator('#interpretation').getAttribute('class')).includes('off'),'disable design cues per query');
  await page.fill('#query','');await settled();
  await press('.tile:nth-child(2) .chooseTile');await press('#book');await settled();
  await press('#contact');await until(()=>document.querySelector('#toast').textContent.includes('已复制拼图'),'contact sheet');
  await press('#later');await settled();check(await page.evaluate(()=>picks.results().items[1]?.moments?.length===6),'reorder picked frames');
  await press('#leaveBook');await settled();
  await page.locator('#scroll').evaluate(node=>{node.scrollTop=node.scrollHeight;});
  await until(()=>document.querySelectorAll('.tile').length>100,'load next page');
  await page.locator('.tile').nth(102).click();await settled();
  const picked=await page.evaluate(()=>playerDesk.item.key);
  await press('#book');await settled();await press('#leaveBook');await settled();
  check(await page.evaluate(()=>playerDesk.item.key)===picked,'keep selection outside first hundred after board visit');
  await page.setInputFiles('#chooseFile',path.join(project,'Eagle/logo.png'));
  await until(()=>!document.querySelector('#ref').hidden,'file reference');await settled();
  check(traffic.includes('strip')&&traffic.includes('copy')&&traffic.includes('step')&&traffic.includes('more'),'helper coverage');
  assert.deepEqual(errors,[]);
  await hooks.PluginHide();await wait(1000);
  check(worker.exitCode!==null,'worker exits on hide');
  await callbacks.focus();
  await settled();
  check(await page.locator('#ref').isVisible(),'restore reference on focus without a Show event');
  check(worker.exitCode===null,'worker restarts after resume');
  assert.deepEqual(errors,[]);
  check(lastWrites.length===3,'only requested edits reach SDK');
  console.log('PASSED');
}
run().catch(async e=>{
  console.error(e.stack||e);
  if(page) {await shot('problem').catch(()=>{});console.error('recent calls',traffic.slice(-12));}
  process.exitCode=1;
}).finally(async()=>{
  hooks.PluginBeforeExit?.();
  if(browser) await browser.close();
  fs.rmSync(scratch,{recursive:true,force:true});
});
