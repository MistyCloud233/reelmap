'use strict';
(() => {
  const {shortcut,el,make,show,press,choose,label,toast,failure,safe,on,gallery,format}=window.jj;
  const player=window.playerDesk;
  const refinement=window.refinement,picks=window.picks,language=window.designLanguage;
  let catalog=null,context=null,loading=false,updating=false,connected=false,deferred=false;
  let searchID=0,refID=0,job=0,spinner=0,version='',total=0,paging=false;
  let board=false,boardSelection=null,previous=null,ref=null,restoring=null,resumeRef=null;
  let mode='scene',kind='all',style='subject',aspect='all',scope='all',composing=false;
  let currentIDs,words='',first='',last='',literal='';
  const q=el('query'),after=el('after'),where=el('where');
  q.value=words;
  const ideas=window.reelmapSuggestions;
  let matchesForIdeas=[];
  ideas.bind({
    busy:()=>!connected||updating||loading||composing,
    state:()=>({mode,kind,ids:refinement.ids(),query:q.value.trim(),gap:Number(el('gap').value),
      top:q.value.trim()&&mode!=='sequence'?matchesForIdeas:[],disabled:!connected||board||!!ref}),
    choose(item){
      q.value=item.q;after.value=item.after;
      if(mode==='sequence'){first=item.q;last=item.after;}
      stash();draw();search();
    }
  });
  function warmIdeas(){
    ideas.schedule(!!catalog?.native,!updating&&!!(catalog?.native?catalog.originals:catalog?.indexed));
  }
  function stash() {
    if(board||ref) return;
    if(mode==='scene') words=q.value;
    if(mode==='sequence') {first=q.value;last=after.value;}
    if(mode==='words') literal=q.value;
  }
  function restoreInput() {
    q.value=mode==='sequence'?first:mode==='words'?literal:words;
    after.value=last;
  }
  function draw() {
    const pair=mode==='sequence',byImage=!!ref;
    show('filters',!board);show('bookbar',board);
    press('book',board);
    el('book').title=shortcut(board?'返回搜索  ⌘B':'查看已选画面  ⌘B');
    choose('modes','mode',board?'':mode);
    choose('kinds','kind',kind);choose('styles','style',style);
    where.value=scope;el('mediaRef').value=kind;
    show('after',pair&&!board);show('then',pair&&!board);
    show('gap',pair);show('kinds',!pair&&!byImage);
    show('mediaRef',byImage);show('styles',byImage);
    el('search').querySelector('i[data-icon=search]').hidden=byImage&&!board;
    show('ref',byImage&&!board);show('removeRef',byImage&&!board);
    if(ref) {el('ref').src=ref.image;el('ref').title=ref.name||'参考图';}
    else el('ref').removeAttribute('src');
    q.placeholder=board?'输入内容，返回搜索':pair?'先看到什么':byImage?'再描述想找的画面':mode==='words'?'搜索标题、标签、备注或标注':'描述画面，或粘贴一张参考图';
    q.setAttribute('aria-label',q.placeholder);
    show('clear',!board&&(!!q.value||pair&&!!after.value||byImage));
    if(board||ref)ideas.close();
    show('indexPrompt',!!catalog?.portable&&(!!catalog.waiting||updating)&&!board);
  }
  function setMode(value) {
    if(!value) return;
    if(board) dismissBoard();
    if(ref) undoRef(false);
    if(mode===value) {q.focus();q.select();return;}
    stash();
    const old=mode;
    mode=value;
    if(mode==='words') kind='all';
    if(mode==='scene'&&old==='words') kind='all';
    restoreInput();draw();search();
    q.focus();q.select();
  }
  function setBoard() {
    if(board) {dismissBoard();draw();search(boardSelection);return;}
    if(!picks.count){toast(shortcut('按住 ⌘ 点击图片或按 B 选中当前画面。'));return;}
    stash();
    boardSelection=gallery.selectedItem;
    board=true;q.value='';after.value='';
    draw();search();
  }
  function dismissBoard() {
    if(!board) return;
    board=false;
    if(ref) q.value=ref.text||'';
    else restoreInput();
  }
  function startLoading() {
    ++searchID;
    clearTimeout(job);clearTimeout(spinner);
    player.leave(false);player.pause();
    loading=true;
    spinner=setTimeout(()=>show('progress',true),100);
    el('scroll').setAttribute('aria-busy','true');
    show('next',false);
    return searchID;
  }
  function done() {
    loading=false;
    clearTimeout(spinner);
    show('progress',false);
    el('scroll').setAttribute('aria-busy','false');
  }
  function empty(title,message,action=true) {
    player.blank();
    gallery.append([]);
    show('next',false);show('empty',true);show('reset',action);
    el('empty').querySelector('strong').textContent=title;
    el('empty').querySelector('p').textContent=message;
    el('total').textContent='';
  }
  function noHits() {
    if(!catalog?.originals) empty('还没有可搜索的画面','点下方的更新按钮，为当前素材库建立索引。',false);
    else if(board) empty('尚未选择画面','浏览素材时按 B 或勾选缩略图。');
    else if(scope!=='all'&&!currentIDs?.length)
      empty(scope==='selection'?'Eagle 里没有选中素材':'还没有选中文件夹','请在 Eagle 中选好内容，再回到 Reelmap。');
    else if(catalog.portable&&catalog.waiting&&mode!=='words'&&(q.value.trim()||ref))
      empty(updating?'正在识别画面':'还没有已识别的匹配画面',updating?'索引建立后会自动显示结果，也可以先按文件名和标签搜索。':'点「建立索引」开始识别，或切换到「文字」搜索。',false);
    else if(refinement.active) empty('没有符合条件的素材','可以移除部分筛选条件。');
    else if(mode==='sequence') empty('没有找到符合间隔的片段','试试放宽画面间隔，或减少筛选条件。');
    else empty('没有符合条件的素材','可以换个词，或检查检索范围和画幅。');
  }
  function search(wanted,delay=0) {
    if(!connected) return;
    deferred=false;
    const token=startLoading();
    const selection=board?'board':ref?'reference':mode;
    const how=mode==='sequence'?'video':kind;
    const order=refinement.order(mode,!!(q.value.trim()||ref),how,board);
    const hint=language.guide(board||mode==='words'?'':q.value,board||mode!=='sequence'?'':after.value);
    if(!board && mode==='sequence'&&(!q.value.trim()||!after.value.trim())) {
      done();
      empty('分别描述前后的画面','Reelmap 会在同一段视频中，按顺序找出相近的两帧。',false);
      return;
    }
    const filters={query:q.value.trim(),after:after.value.trim(),mode:selection,scope:how,
      aspect:refinement.value.aspect,style,gap:Number(el('gap').value),ids:board?undefined:refinement.ids(),
      sort:order,ratings:order==='rating'?picks.ratings:undefined,notes:mode==='words'?picks.notes:undefined,...hint};
    job=setTimeout(async()=>{
      try {
        if(token!==searchID || !connected) return;
        const found=board?picks.results():await lens.rpc('find',filters);
        if(token!==searchID || !connected) return;
        version=found.version;
        total=found.total;
        matchesForIdeas=found.items.slice(0,24).map(t=>t.id);
        ideas.result(total>0);
        if(total===0) {noHits();return;}
        show('empty',false);
        const ranked=!board&&mode!=='words'&&(!!filters.query||!!ref);
        el('total').textContent=format(total)+(kind==='pdf'&&!board?' 页':' 项');
        el('total').title=ranked?'相似度较低的结果可能与描述无关。':'显示当前筛选范围内的结果';
        // Changes of focus and of view should preserve a selection beyond page one.
        if(wanted?.rank>=found.items.length) {
          while(wanted.rank>=found.items.length && found.items.length<total) {
            const page=await lens.rpc('more',{offset:found.items.length});
            if(token!==searchID||!connected) return;
            if(page.version!==version||page.offset!==found.items.length||!page.items.length) break;
            found.items.push(...page.items);
          }
        }
        gallery.append(found.items);
        show('next',total>gallery.length);
        const focus=wanted?gallery.which(wanted):-1;
        if(restoring?.item && focus>=0 && found.items[focus]?.stamp===restoring.item.stamp) {
          const restore=restoring;
          restoring=null;
          gallery.selected(focus,true);
          await player.load(restore.item);
          if(token===searchID && restore.strip && player.hasMedia) player.action('s');
        } else {restoring=null;gallery.select(focus<0?0:focus,focus>0);}
      } catch(e) {
        if(token===searchID && connected) empty('搜索暂时未完成',e.message);
      } finally {if(token===searchID) done();}
    },delay);
  }
  async function more() {
    if(loading||paging||gallery.length>=total||!connected) return;
    const token=searchID;
    paging=true;
    try {
      const batch=await lens.rpc('more',{offset:gallery.length});
      if(token!==searchID || batch.version!==version || batch.offset!==gallery.length) return;
      gallery.append(batch.items,true);show('next',total>gallery.length);
    } catch(e) {if(token===searchID) failure(e);}
    finally {paging=false;}
  }
  async function reference(input) {
    if(!connected) return;
    const ticket=++refID;
    player.pause();player.leave();
    const result=await lens.rpc('reference',input);
    if(ticket!==refID) return;
    if(board) dismissBoard();
    stash();
    if(!ref) previous={mode,kind,aspect,scope,currentIDs,focus:gallery.selectedItem};
    mode='scene';kind='all';style='subject';aspect='all';
    if(scope==='selection'&&input.key && currentIDs?.length<=1) {scope='all';currentIDs=undefined;}
    resumeRef=input.picture?{picture:result.image.split(',')[1]}:{...input};
    ref=result;q.value='';after.value='';
    draw();search();
  }
  function undoRef(reload=true) {
    ++refID;
    if(!ref) return;
    ref=null;resumeRef=null;
    const back=previous;
    if(back) {mode=back.mode;kind=back.kind;aspect=back.aspect;scope=back.scope;currentIDs=back.currentIDs;}
    previous=null;restoreInput();draw();
    if(reload) search(back?.focus);
  }
  async function fileReference(file) {
    if(!file || !file.type?.startsWith('image/')) throw new Error('请选择一张图片。');
    let input=file;
    if(file.size>15*1024*1024) {
      const bmp=await createImageBitmap(file);
      const factor=Math.min(1,1700/Math.max(bmp.width,bmp.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bmp.width*factor));
      canvas.height=Math.max(1,Math.round(bmp.height*factor));
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bmp,0,0,canvas.width,canvas.height);bmp.close();
      input=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));
    }
    const picture=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result).split(',')[1]);
      reader.onerror=()=>reject(new Error('无法读取这张参考图。'));
      reader.readAsDataURL(input);
    });
    await reference({picture});
  }
  function reset() {
    dismissBoard();undoRef(false);scope='all';aspect='all';kind='all';mode='scene';currentIDs=undefined;
    words='';q.value=after.value='';refinement.reset();draw();search();
  }
  let scopeVersion=0;
  async function changeScope(next,only=false,quiet=false) {
    const request=++scopeVersion;
    const ids=await lens.scope(next);
    if(request!==scopeVersion) return;
    if(quiet && JSON.stringify(ids)===JSON.stringify(currentIDs)) return;
    if(only) {
      dismissBoard();undoRef(false);mode='scene';kind='all';aspect='all';words='';
      q.value=after.value='';
    }
    scope=next;currentIDs=ids;
    if(!quiet && scope!=='all'&&ids?.length) toast((next==='folder'?'已限定到当前文件夹，共 ':'已选中 ')+format(ids.length)+' 份素材');
    draw();search();
  }
  function input(e) {
    if(composing||e.isComposing) return;
    ideas.changed();
    restoring=null;
    if(board) {
      const text=q.value;dismissBoard();undoRef(false);mode='scene';kind='all';q.value=text;
    }
    stash();
    if(ref) ref.text=q.value;
    draw();search(null,230);
  }
  for(const node of [q,after]) {
    node.addEventListener('compositionstart',()=>{composing=true;ideas.close();});
    node.addEventListener('compositionend',e=>{composing=false;input(e);});
    node.addEventListener('input',input);
    node.addEventListener('keydown',e=>{
      if(e.isComposing||composing) return;
      if(ideas.keys(e)){e.preventDefault();e.stopPropagation();return;}
      if(e.key==='Enter') {
        e.preventDefault();e.stopPropagation();
        if(node===q && mode==='sequence' && !after.value.trim()) {after.focus();return;}
        ideas.remember(true);ideas.close();node.blur();search(gallery.selectedItem);
      } else if(e.key==='ArrowDown') {e.preventDefault();e.stopPropagation();node.blur();if(!player.hasMedia) gallery.select(0);}
    });
  }
  on('clear',()=>{
    if(ref&&!q.value) {undoRef();return;}
    q.value='';after.value='';input({});q.focus();
  });
  on('removeRef',()=>undoRef());
  on('reset',reset);on('book',setBoard);on('leaveBook',setBoard);
  on('legacy',async()=>{
    const result=await lens.rpc('archive');
    if(!result.items?.length) {toast('当前库中没有可打开的旧记录。');return;}
    el('about').close();
    picks.restore(result.items);
    if(!board)setBoard();else search();
  });
  refinement.bind(()=>({ids:scope==='all'?undefined:currentIDs,kind:mode==='sequence'?'video':kind}),()=>{
    if(board)dismissBoard();
    draw();search();
  });
  language.bind(()=>search());
  picks.bind({
    change(item){
      if(!board)return;
      if(!picks.count){setBoard();return;}
      search(item||gallery.selectedItem);
    },
    rating(){if(!board&&(el('order').value==='rating'||refinement.value.rating))search(gallery.selectedItem);},
    async filter(key,value){
      if(board)dismissBoard();
      await refinement.apply(key,value);
    }
  });
  on('modes',e=>setMode(e.target.closest('[data-mode]')?.dataset.mode));
  on('styles',e=>{
    const key=e.target.closest('[data-style]')?.dataset.style;
    if(key&&key!==style) {style=key;draw();search();}
  });
  function filterKind(key) {if(key&&key!==kind) {kind=key;draw();search();}}
  on('kinds',e=>filterKind(e.target.closest('[data-kind]')?.dataset.kind));
  on('mediaRef',e=>filterKind(e.target.value),'change');
  on('gap',()=>search(),'change');
  on('where',async()=>{try {await changeScope(where.value);} catch(e){where.value=scope;throw e;}},'change');
  on('choose',()=>el('chooseFile').click());
  on('chooseFile',e=>{const f=e.target.files[0];e.target.value='';if(f) return fileReference(f);},'change');
  document.addEventListener('paste',safe(e=>{
    const file=Array.from(e.clipboardData?.files||[]).find(x=>x.type.startsWith('image/'));
    if(file) {e.preventDefault();return fileReference(file);}
  }));
  window.addEventListener('dragover',e=>{e.preventDefault();if(e.dataTransfer?.types.includes('Files')) show('drop',true);});
  window.addEventListener('dragleave',e=>{if(!e.relatedTarget) show('drop',false);});
  window.addEventListener('drop',safe(e=>{
    e.preventDefault();show('drop',false);
    const incoming=e.dataTransfer?.files[0];
    if(incoming) return fileReference(incoming);
    toast('可以拖入图片，或在 Eagle 中复制图片后粘贴。');
  }));
function status(stage) {
    if(!catalog) return;
    const c=catalog,work=!!updating;
    let state=format(c.videos)+' 段视频   '+format(c.stills)+' 张图片   '+format(c.pages)+' 页 PDF';
    if(c.waiting>0) state='有 '+format(c.waiting)+' 项待更新';
    if(work) state=stage||'正在检查素材库';
    el('status').classList.toggle('working',work);
    el('status').setAttribute('aria-label','帮助和索引状态');
    show('indexPrompt',!!c.portable&&(!!c.waiting||work)&&!board);
    el('indexPrompt').querySelector('span').textContent=work?state:c.waiting?'还有 '+format(c.waiting)+' 项待识别，可先搜文字。':'';
    el('indexNow').textContent=work?'暂停':'建立索引';
    show('legacy',!!c.legacy);
    el('status').title=work?state:'帮助和索引状态';
    label('update',work?'暂停更新':c.portable&&!c.indexed&&c.waiting?'建立索引':'更新索引');
    el('refresh').classList.toggle('working',work);
    el('refresh').title=work?'暂停更新':shortcut('更新索引  ⌘R');
    el('summary').textContent=(c.portable&&c.waiting?'当前库有 ':'已收录 ')+format(c.originals)+' 份素材';
    el('stillCount').textContent=format(c.stills)+' 张';
    el('movieCount').textContent=format(c.videos)+' 段';
    el('paperCount').textContent=format(c.documents)+' 份'+(c.pages?'（'+format(c.pages)+' 页）':'');
    el('indexedCount').textContent=format(c.portable?c.indexed:c.frames+c.stills+c.pages)+' 幅';
    el('dbState').textContent=work?state:c.waiting?format(c.waiting)+' 项待更新':'';
    show('dbState',work||!!c.waiting);
    const target=el('issues');
    const expanded=!!target.querySelector('details[open]');
    if(work&&target.childElementCount)return;
    target.replaceChildren();
    if(c.unread) {
      const details=make('details');
      details.open=expanded;
      details.append(make('summary','',format(c.unread)+' 份暂时无法读取'));
      for(const issue of c.issues) {
        const name=make('strong','',issue.title);
        const line=make('div');line.append(name,document.createTextNode('　'+issue.reason));
        details.append(line);
      }
      target.append(details);
    }
  }
  function about(keys=false) {
    if(!catalog||document.querySelector('dialog[open]')) return;
    player.pause();ideas.close();
    el('counts').open=false;show('numbers',false);
    el('shortcuts').open=keys===true;
    const issues=el('issues').querySelector('details');
    if(issues)issues.open=false;
    el('about').showModal();
    el('aboutTitle').focus({preventScroll:true});
  }
  el('counts').addEventListener('toggle',()=>show('numbers',el('counts').open));
  on('status',()=>about());
  on('hideInfo',()=>el('about').close());
  on('about',e=>{
    if(e.target!==el('about'))return;
    const r=e.target.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();
  });
  on('retry',()=>lens.connect());
  async function sync() {
    if(!connected) return;
    if(updating) {
      await lens.rpc('stop');
      status('正在停止更新');
    } else {
      updating=true;status();
      try {
        const result=await lens.rpc('refresh');
        if(!result.started) {updating=!!result.busy;status();}
      } catch(e) {updating=false;status();throw e;}
    }
  }
  on('indexNow',sync);
  on('refresh',sync);on('update',sync);
  function event(m) {
    if(!connected) return;
    if(m.event==='partial') {
      catalog=m;
      if(!board&&!player.strip&&!player.hasRange&&!loading&&el('empty').hidden===false&&mode!=='words')search();
    } else if(m.event==='progress') {
      updating=true;status(m.stage+'  '+format(m.done)+' / '+format(m.count));
    } else if(m.event==='refreshError') {
      updating=false;status();toast(m.error,4100);
    } else if(m.event==='refreshed') {
      catalog=m;updating=false;status();warmIdeas();refinement.refresh().then(()=>{if(refinement.active&&!player.strip&&!player.hasRange)search(gallery.selectedItem);}).catch(failure);
      if(ref) undoRef(false);
      if(player.strip || player.hasRange) deferred=true;
      else search(gallery.selectedItem);
      toast(catalog.waiting?'已保留完成的索引。':'索引已更新');
    }
  }
  function showIntro(title,message,retry=false) {
    ideas.reset();
    if(el('about').open) el('about').close();
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
    show('intro',true);
    el('introTitle').textContent=title;
    el('introText').textContent=message;
    show('again',retry);
    document.querySelector('main').inert=true;document.querySelector('.top').inert=true;
  }
  function suspended() {
    ++searchID;++scopeVersion;++refID;
    connected=false;updating=false;loading=false;
    clearTimeout(job);done();player.pause();
    restoring={item:player.pending,match:gallery.selectedItem,strip:player.strip};
    showIntro('Reelmap 已暂停','回到这个窗口时，将重新连接本机索引。',true);
  }
  function connecting(same=false) {
    ++searchID;++scopeVersion;++refID;
    connected=false;updating=false;loading=false;
    player.blank();gallery.append([]);done();
    if(!same) {
      restoring=null;matchesForIdeas=[];
      picks.reset();refinement.reset(true);
      if(ref) undoRef(false);
      dismissBoard();
      currentIDs=undefined;scope='all';boardSelection=null;
      q.value=after.value=words=literal=first=last='';mode='scene';kind='all';
    }
    showIntro('正在读取 Eagle 素材库','第一次搜索会载入本机模型。');
  }
  async function ready(info,selection) {
    const request=searchID;
    catalog=info;context=selection;updating=catalog.busy;
    if(restoring) {
      if(ref && resumeRef) {
        try {await lens.rpc('reference',resumeRef);}
        catch {undoRef(false);}
      }
      if(scope!=='all') {
        try {currentIDs=await lens.scope(scope);}
        catch {scope='all';currentIDs=undefined;}
      }
      if(request!==searchID) return;
    }
    connected=true;
    ideas.reset(info.historyKey);warmIdeas();
    document.querySelector('main').inert=false;document.querySelector('.top').inert=false;
    if(refinement.active)await refinement.refresh().catch(failure);
    else refinement.refresh().catch(failure);
    if(request!==searchID)return;
    draw();status();
    show('intro',false);search(restoring?.match);
    if(catalog.waiting&&!catalog.portable) toast(shortcut('有 '+format(catalog.waiting)+' 项待更新。按 ⌘R 开始建立索引。'),4500);
  }
  function error(message) {
    connected=false;player.blank();
    showIntro('暂时无法连接 Reelmap',message,true);
  }
  async function focus() {
    if(!connected||loading||player.strip||document.querySelector('dialog[open]')) return;
    picks.readMeta().catch(()=>{});
    if(scope!=='all'&&!board) await changeScope(scope,false,true);
    else if(deferred&&!player.hasRange) {deferred=false;search(gallery.selectedItem);}
  }
  function handleKeys(e) {
    if(!connected||e.isComposing||composing||document.querySelector('dialog[open]')||e.defaultPrevented) return;
    const key=e.key.toLowerCase();
    const input=e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target.isContentEditable;
    const command=e.metaKey||e.ctrlKey;
    if(command && !e.altKey) {
      if(key==='f'||key==='l') {
        e.preventDefault();
        if(player.strip) player.leave();
        if(board) setBoard();
        q.focus();q.select();ideas.open(q);return;
      }
      if(key==='b') {e.preventDefault();setBoard();return;}
      if(key==='r') {e.preventDefault();if(!updating) return sync();return;}
      if(key==='c'&&(!input||e.shiftKey)&&!window.getSelection()?.toString()) {
        e.preventDefault();return player.action(e.shiftKey?'path':'copy');
      }
      return;
    }
    if(key==='escape') {
      e.preventDefault();
      if(!el('menu').hidden) show('menu',false);
      else if(input) e.target.blur();
      else if(!el('ratingPop').hidden){show('ratingPop',false);el('rate').focus();}
      else if(player.strip) player.leave();
      else if(board) setBoard();
      else if(ref) undoRef();
      else if(player.hasRange) player.action('escape');
      return;
    }
    if(!el('ratingPop').hidden&&['arrowleft','arrowright'].includes(key)){
      e.preventDefault();
      const buttons=[...el('stars').children],index=buttons.indexOf(document.activeElement);
      buttons[Math.min(4,Math.max(0,index+(key==='arrowright'?1:-1)))].focus();return;
    }
    if(input || e.altKey || e.target instanceof HTMLSelectElement) return;
    if(key==='?'||key==='/') {e.preventDefault();if(e.shiftKey) about(true);else{q.focus();q.select();}return;}
    if(['arrowup','arrowdown','arrowleft','arrowright',' ','enter','l','s','b','p','t','r','i','o','z','m'].includes(key)) {
      if((key===' '||key==='enter') && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return;
      e.preventDefault();
      if(!e.repeat || key.startsWith('arrow')) return player.action(key);
    }
  }
  window.addEventListener('keydown',safe(handleKeys));
  document.addEventListener('visibilitychange',()=>{if(document.hidden) player.pause();});
  document.addEventListener('pointerup',e=>{
    const target=e.target.closest('button');
    if(target) requestAnimationFrame(()=>target.blur());
  });
  player.bind({reference});
  gallery.bind(player.load,more);
  draw();
  if(window.lens) {
    try {lens.attach({ready,connecting,suspended,error,event,focus:safe(focus)});}
    catch(e) {error('无法读取 Eagle 插件接口，请在 Eagle 中重新打开 Reelmap。');}
  } else error('请从 Eagle 的插件菜单打开 Reelmap。');
})();
