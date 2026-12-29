'use strict';
(() => {
  const {el,make,setIcon,clamp,show,press,choose,label,clock,toast,failure,safe,on,drag,thumb,nearest,gallery}=window.jj;
  const movie=el('movie'), image=el('image'), bar=el('timeline');
  let row=null,doc=null,revision=0,playing=false,playhead=0,muted=true,failed=false,turn=0;
  let range=null,loop=false,zoom=null,clickFrame=0,frameTimer=0,queuedSteps=0,stepping=false;
  let strip=false,slices=[],selected=0,style='change',building=0,regen=0,stopMark=0,oldState=null;
  let callbacks={};
  const duration=()=>Math.max(.001,row?.duration||0);
  const limit=t=>clamp(t,0,duration()-.001);
  const interval=()=>zoom||[0,duration()];
  function identity() {
    if(!row) throw new Error('请先选一份素材');
    return {key:row.key,stamp:row.stamp};
  }
  function point(withRange=false) {
    const start=withRange&&range;
    return {...identity(),time:start?range[0]:playhead,end:start?range[1]:undefined};
  }
  const pos=t=>{
    const [a,b]=interval();
    return Math.max(0,Math.min((t-a)/(b-a),1))*100+'%';
  };
  function refreshHead() {
    el('time').textContent=clock(playhead,2);
    el('head').style.left=pos(playhead);
    bar.setAttribute('aria-valuenow',String(Number(playhead.toFixed(2))));
    bar.setAttribute('aria-valuetext',clock(playhead,2));
    if(range) {
      const a=pos(range[0]),b=pos(range[1]), bounds=el('bounds');
      bounds.style.left=a; bounds.style.width='calc('+b+' - '+a+')';
      el('shadeA').style.width=a; el('shadeB').style.width='calc(100% - '+b+')';
      el('period').textContent=clock(range[0],2)+' – '+clock(range[1],2);
      el('period').title='选区时长 '+(range[1]-range[0]).toFixed(2)+' 秒';
    }
  }
  function refreshMarkers() {
    const markers=el('markers');
    if(!row?.video) return;
    const times=[row.time,...(doc?.other||[])].sort((a,b)=>a-b);
    markers.replaceChildren();
    if(times.length>1) {
      markers.append(make('span','', '相似帧'));
      for(const t of times) {
        const button=make('button','',clock(t,1));
        button.dataset.time=t;
        button.title='跳到 '+clock(t,2);
        if(Math.abs(t-playhead)<.08) button.setAttribute('aria-current','true');
        button.addEventListener('click',()=>{if(zoom && (t<zoom[0]||t>zoom[1])) toggleZoom();seek(t);});
        markers.append(button);
      }
    }
    show('markers',!range && times.length>1);
    show('trim',!!range);
    show('cut',!range);
    show('clearRange',!strip);
    for(const id of ['bounds','shadeA','shadeB']) show(id,!!range);
    press('zoom',!!zoom);press('loop',loop);
    el('zoom').title=zoom?'显示完整时间轴  Z':'放大时间轴  Z';
    el('loop').title=loop?'停止循环播放  L':'循环播放选区  L';
    refreshHead();
  }
  function cells() {
    if(!doc || !row?.video) return;
    const [a,b]=interval(),n=clamp(Math.round(bar.clientWidth/45),8,24);
    const items=document.createDocumentFragment();
    for(let k=0;k<n;k++) {
      const index=nearest(doc.times,a+(b-a)*(k+.5)/n);
      items.append(thumb(row.key,index,true));
    }
    if(doc.other?.length) for(const t of [row.time,...doc.other]) {
      if(t<a || t>b) continue;
      const mark=make('em');
      mark.style.left=pos(t);items.append(mark);
    }
    for(const mark of doc.markers||[]){
      if(mark.time<a||mark.time>b)continue;
      const dot=make('button','moment');
      dot.title=clock(mark.time,2)+'  '+mark.text;dot.style.left=pos(mark.time);
      dot.addEventListener('pointerdown',e=>e.stopPropagation());
      dot.addEventListener('click',e=>{e.stopPropagation();seek(mark.time);});
      items.append(dot);
    }
    el('cells').replaceChildren(items);
    refreshMarkers();
  }
  let resizeTimer;
  new ResizeObserver(()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(cells,110);}).observe(bar);
  function advance(t) {
    playhead=limit(t);
    if(zoom&&(playhead<zoom[0]-.001||playhead>zoom[1]+.001)) {
      setZoom(playhead,zoom[1]-zoom[0]);
      cells();
    }
    refreshHead();
  }
  function setPlaying(on) {
    playing=on;
    setIcon(el('play'),on?'pause':'play');
    el('play').setAttribute('aria-label',on?'暂停':'播放');
  }
  function pause(sync=true) {
    if(playing && sync && !movie.seeking && !failed) advance(movie.currentTime);
    cancelAnimationFrame(clickFrame);
    movie.pause();
    setPlaying(false);
  }
  async function preciseFrame() {
    if(!row) return;
    const snap=revision,at=playhead,token=++turn;
    try {
      const result=await lens.rpc('frame',{...point(),quality:'high'});
      if(snap!==revision||token!==turn||Math.abs(at-playhead)>.002||playing) return;
      image.onerror=null;
      image.src=result.image;image.hidden=false;movie.hidden=true;
    } catch(e) {if(snap===revision && token===turn) failure(e);}
  }
  function seek(t,final=true,stepped=false) {
    if(!row?.video) return;
    if(!stepped) {queuedSteps=0;stopMark++;}
    ++turn;
    pause(false);
    clearTimeout(frameTimer);
    advance(t);
    if(!failed&&movie.readyState>=1) {
      movie.currentTime=playhead+.00001;
      movie.hidden=false;image.hidden=true;
    } else if(failed) {
      frameTimer=setTimeout(preciseFrame,final?10:135);
    }
    if(final) refreshMarkers();
  }
  async function step(n) {
    if(!row?.video || !n) return;
    pause();
    queuedSteps+=n;
    if(stepping) return;
    stepping=true;
    try {
      while(queuedSteps) {
        const steps=queuedSteps;queuedSteps=0;
        const mark=stopMark,token=revision;
        const result=await lens.rpc('step',{...point(),steps});
        if(mark===stopMark && revision===token) seek(result.time,true,true);
      }
    } finally {stepping=false;}
  }
  function tick() {
    if(!playing || !row?.video || failed) return;
    const [a,b]=range||[0,duration()];
    if(!movie.seeking && (movie.ended || movie.currentTime>=b-.001)) {
      if(loop && range) {
        movie.currentTime=a+.00001;
        advance(a);
        if(movie.paused) movie.play().catch(()=>pause(false));
      } else {seek(b);return;}
    } else if(!movie.seeking) advance(movie.currentTime);
    clickFrame=requestAnimationFrame(tick);
  }
  function unsupported() {
    if(!row?.video||failed) return;
    pause(false);failed=true;movie.hidden=true;image.hidden=false;
    el('decode').textContent='无法连续播放。点击回到 Eagle。';
    show('decode',true);
    preciseFrame();
  }
  async function toggle() {
    if(!row?.video) return;
    if(playing) {pause();return;}
    if(failed) return lens.reveal(row.id);
    if(movie.readyState<1) return toast('正在定位到原片，请稍候。');
    queuedSteps=0;stopMark++;
    const [a,b]=range||[0,duration()];
    if(playhead<a || playhead>=b-.002) seek(a);
    ++turn;
    const snapshot=revision;
    image.hidden=true;movie.hidden=false;
    movie.playbackRate=Number(el('speed').value);
    setPlaying(true);
    try {
      await movie.play();
      if(snapshot===revision && playing) {cancelAnimationFrame(clickFrame);tick();}
    } catch(e) {if(snapshot===revision && e.name!=='AbortError') unsupported();}
  }
  function silence() {
    muted=!muted;
    movie.muted=muted;
    el('silence').title=muted?'打开声音  M':'关闭声音  M';
    setIcon(el('silence'),muted?'mute':'volume');
  }
  function setZoom(center,size) {
    size=Math.min(size,duration());
    const a=clamp(center-size*.5,0,duration()-size);
    zoom=[a,a+size];
  }
  function toggleZoom() {
    if(!row?.video) return;
    if(zoom) zoom=null;
    else setZoom(playhead,Math.min(duration()*.75,Math.max(2.6,Math.min(12,range?(range[1]-range[0])*1.7:6))));
    cells();
  }
  function around() {
    const len=Math.min(4,duration()-.001),a=clamp(playhead-len*.45,0,duration()-.001-len);
    return [a,a+len];
  }
  function follow() {
    if(range && duration()>18 && (range[1]-range[0])*1.65<duration())
      setZoom((range[0]+range[1])/2,Math.max(4,(range[1]-range[0])*1.85));
  }
  function cut() {
    if(!row?.video) return;
    pause();range=range||around();loop=true;follow();cells();
  }
  function edge(which,to=playhead,final=true) {
    if(!row?.video) return;
    const min=Math.min(duration()-.001,Math.max(.04,row.step));
    const [a,b]=range||[0,duration()-.001];
    range=which===0?[clamp(to,0,b-min),b]:[a,clamp(to,a+min,duration()-.001)];
    loop=true;
    seek(range[which],final);
    if(strip) {
      if(!final) invalidate();
      else build();
    }
  }
  function clearRange() {
    if(strip) return;
    range=null;loop=false;zoom=null;cells();
  }
  function locate(e) {
    const rect=bar.getBoundingClientRect(),[a,b]=interval();
    return a+(b-a)*clamp((e.clientX-rect.left)/rect.width,0,1);
  }
  let dragging=false;
  drag(bar,(e,target)=>{
    dragging=true;
    const t=locate(e);
    if(target.id==='a'||target.id==='b') edge(target.id==='a'?0:1,t,false);
    else seek(t,false);
  },(e,target)=>{
    if(!dragging) return;
    dragging=false;
    if(target.id==='a'||target.id==='b') edge(target.id==='a'?0:1,range[target.id==='a'?0:1]);
    else seek(playhead);
    show('hoverTime',false);
  });
  bar.addEventListener('pointermove',e=>{
    const t=locate(e),caption=el('hoverTime');
    caption.textContent=clock(t,2);
    caption.style.left='clamp(36px, '+pos(t)+', calc(100% - 36px))';
    caption.hidden=false;
  });
  bar.addEventListener('pointerleave',()=>show('hoverTime',false));
  on('play',toggle);on('back',()=>step(-1));on('forward',()=>step(1));
  on('cut',cut);on('silence',silence);on('zoom',toggleZoom);
  on('clearRange',clearRange);on('loop',()=>{loop=!loop;refreshMarkers();});
  on('startHere',()=>edge(0));on('endHere',()=>edge(1));
  on('speed',()=>{movie.playbackRate=Number(el('speed').value);},'change');
  on('canvas',()=>{if(row?.video) return toggle();});
function blank() {
    ++revision;++turn;++stopMark;queuedSteps=0;
    pause(false);
    clearTimeout(frameTimer);
    if(strip) leave(false);
    window.picks.clear();
    row=null;doc=null;range=null;zoom=null;failed=false;
    playhead=0;loop=false;
    movie.onloadedmetadata=movie.onerror=movie.onseeked=null;
    image.onerror=null;
    movie.removeAttribute('src');movie.load();
    image.removeAttribute('src');image.hidden=false;
    el('cells').replaceChildren();
    show('decode',false);show('movie',false);
    show('noMedia',true);show('viewer',false);show('menu',false);
  }
  async function load(item) {
    blank();
    if(!item) return;
    const token=revision;
    try {
      const result=await lens.rpc('preview',{key:item.key,stamp:item.stamp,time:item.time||0,end:item.end||undefined});
      if(token!==revision) return;
      doc=result;
      row={...result.item,note:item.note,moments:item.moments,clipID:item.clipID};
      show('writeNote',!!row.clipID);
      window.picks.loaded(row,doc);
      label('sourceFields','查看 Eagle 信息');
      el('back').title=row.estimatedFPS?'后退约 1/30 秒  ←':'上一帧  ←';
      el('forward').title=row.estimatedFPS?'前进约 1/30 秒  →':'下一帧  →';
      label('split',row.moments?.length>1?'查看分镜':'拆分镜');
      playhead=row.time;
      if(row.end>row.time) {range=[row.time,row.end];loop=true;follow();}
      const name=el('meta').querySelector('h1');
      name.textContent=row.title;name.title=row.title;
      const by=el('meta').querySelector('.by');
      by.textContent=[row.by,row.previewOnly?'Eagle 预览图':row.size,row.video&&!row.estimatedFPS?(1/row.step).toFixed(2)+' fps':''].filter(Boolean).join('    ');
      by.title='查看来源、颜色、标签和备注';
      by.setAttribute('role','button');by.tabIndex=0;
      by.onclick=()=>el('sourceFields').click();
      by.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();el('sourceFields').click();}};
      el('canvas').toggleAttribute('data-video',row.video);
      el('note').textContent=row.note||'';
      show('note',!!row.note);
      show('noMedia',false);show('viewer',true);
      show('pager',!!row.page);show('player',row.video);show('split',row.video);
      label('copy',row.video?'复制当前帧':row.page?'复制本页':row.previewOnly?'复制预览图':'复制图片');
      el('copy').title=el('copy').textContent+window.jj.shortcut('  ⌘C');
      if(row.page) {
        el('page').value=String(row.page);el('page').max=String(row.pageCount);
        el('pages').textContent='共 '+row.pageCount+' 页';
        el('previousPage').disabled=row.page===1;
        el('nextPage').disabled=row.page>=row.pageCount;
      }
      if(doc.poster) image.src=doc.poster;
      if(row.video) {
        el('full').textContent='/ '+clock(row.duration,0);
        bar.setAttribute('aria-valuemax',String(row.duration));
        cells();
        movie.muted=muted;
        movie.onloadedmetadata=()=>{
          if(token!==revision) return;
          movie.currentTime=playhead+.00001;
          movie.playbackRate=Number(el('speed').value);
        };
        movie.onseeked=()=>{
          if(token===revision&&!failed) {show('movie',true);show('image',false);}
        };
        movie.onerror=()=>{if(token===revision && movie.getAttribute('src')) unsupported();};
        movie.src=result.url;
        movie.load();
      } else if(result.url) {
        image.onerror=()=>{
          image.onerror=null;
          if(token===revision) {if(doc.poster) image.src=doc.poster;preciseFrame();}
        };
        image.src=result.url;
      }
    } catch (e) {if(token===revision) failure(e);}
  }
  async function page(pageNumber) {
    if(!row?.page) return;
    const target=clamp(Math.round(pageNumber||row.page),1,row.pageCount);
    el('page').value=String(target);
    if(target===row.page) return;
    const key=row.id+'~'+target;
    await load({key,time:0});
    if(row?.key===key) gallery.selectPage(key);
  }
  on('previousPage',()=>page(row.page-1));
  on('nextPage',()=>page(row.page+1));
  on('page',()=>page(Number(el('page').value)),'change');
  on('page',e=>{if(e.key==='Enter') el('page').blur();},'keydown');

  function invalidate() {
    ++building;
    clearTimeout(regen);
    el('copyStrip').disabled=el('saveStrip').disabled=el('replace').disabled=true;
  }
  function chooseSlice(n,jump=true) {
    if(!slices.length || n<0 || n>=slices.length) return;
    selected=n;
    for(const [index,node] of Array.from(el('slices').children).entries())
      node.setAttribute('aria-current',String(index===n));
    if(jump) seek(slices[n].time);
  }
  function layoutSlices() {
    const target=el('slices'),size=slices.length;
    if(!strip||!size||!target.clientWidth) return;
    const css=getComputedStyle(target),gap=parseFloat(css.columnGap)||8;
    const width=target.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
    const height=target.clientHeight,ratio=row?.ratio||1;
    // Fit as much of each full, uncropped frame as possible. Prefer complete rows.
    let best=-1,columns=1;
    for(let n=1;n<=Math.min(6,size);n++) {
      const rows=Math.ceil(size/n),w=(width-gap*(n-1))/n,h=(height-gap*(rows-1))/rows;
      if(w<106||h<48) continue;
      const scale=Math.min(w/ratio,h);
      const score=scale*(n*rows===size?1:.9);
      if(score>best) {best=score;columns=n;}
    }
    target.style.gridTemplateColumns='repeat('+columns+',minmax(0,1fr))';
    target.style.gridTemplateRows='repeat('+Math.ceil(size/columns)+',minmax(86px,1fr))';
  }
  new ResizeObserver(layoutSlices).observe(el('slices'));
  function renderSlices() {
    const target=el('slices');
    target.replaceChildren();
    layoutSlices();
    for(const [index,item] of slices.entries()) {
      const tile=make('button','slice');
      const picture=make('img');picture.src=item.image;picture.alt='';
      tile.append(picture,make('b','',clock(item.time,2)));
      tile.title='查看第 '+(index+1)+' 格';
      tile.addEventListener('click',()=>chooseSlice(index));
      target.append(tile);
    }
    chooseSlice(selected,false);
    el('copyStrip').disabled=el('saveStrip').disabled=el('replace').disabled=slices.length===0;
  }
  function message(text) {
    const target=el('slices');
    target.style.gridTemplateColumns='';target.style.gridTemplateRows='';
    target.replaceChildren(make('div','empty',text));
  }
  function build(fixed) {
    invalidate();
    const token=building;
    if(!strip||!row?.video||!range) return;
    slices=[];selected=0;
    message('正在从原片提取画面');
    regen=setTimeout(async()=>{
      try {
        const count=+el('count').value;
        const result=await lens.rpc('strip',{...point(true),count,even:style==='even',sample:fixed});
        if(!strip||token!==building) return;
        slices=result.slices;
        selected=nearest(slices.map(s=>s.time),playhead);
        renderSlices();
        if(!fixed && slices.length<count) toast('选区只有 '+slices.length+' 帧可用，拉长选区可以看到更多画面。');
      } catch(e) {if(strip && token===building) message(e.message||'未能拆出分镜，请扩大选区。');}
    },110);
  }
  function split() {
    if(!row?.video||strip) return;
    pause();
    oldState={range,zoom,loop,playhead,scroll:el('scroll').scrollTop};
    strip=true;
    label('split','返回结果');
    el('split').title='退出分镜  S';
    cut();
    show('left',false);show('strip',true);
    const fixed=row.moments?.length>=2&&Math.abs(row.time-range[0])<.002&&Math.abs(row.end-range[1])<.002?row.moments:undefined;
    if(fixed && [4,6,8,12].includes(fixed.length)) el('count').value=String(fixed.length);
    build(fixed);
  }
  function leave(restore=true) {
    if(!strip) return;
    invalidate();strip=false;
    label('split',row?.moments?.length>1?'查看分镜':'拆分镜');
    el('split').title='把选区拆成分镜  S';
    slices=[];
    el('slices').replaceChildren();
    show('strip',false);show('left',true);
    gallery.layout();
    el('scroll').scrollTop=oldState.scroll;
    if(restore&&row) {
      range=oldState.range;zoom=oldState.zoom;loop=oldState.loop;
      seek(oldState.playhead);cells();
    }
    oldState=null;
  }
  async function replace() {
    if(!strip||el('replace').disabled||!range||!slices.length) return;
    pause();
    const i=selected,token=building;
    if(playhead<range[0]-row.step*1.5 || playhead>range[1]+row.step*1.5) throw new Error('请先把播放头移到选区内。');
    const capture=await lens.rpc('frame',point());
    if(token!==building) return;
    if(slices.some((s,k)=>k!==i && Math.abs(s.time-capture.time)<.001))
      throw new Error('这一帧已经在分镜里了。');
    slices[i]=capture;slices.sort((a,b)=>a.time-b.time);
    selected=slices.indexOf(capture);
    renderSlices();
    toast('已替换画面，分镜按时间排列。');
  }
  async function deliver(op,all=false) {
    if(!row) return;
    if(all&&(!strip||el('copyStrip').disabled||slices.length<2)) throw new Error('请等分镜提取完成。');
    pause();
    const info=point(all||op==='save'||op==='link');
    if(all) info.sample=slices.map(x=>x.time);
    if(row.note && op==='link' && info.time===row.time && (info.end||0)===row.end) info.note=row.note;
    if(op==='save'){
      const t=info.time||0;
      window.picks.add({...row,...info,n:nearest(doc.times,t),end:info.end||0,endN:info.end?nearest(doc.times,info.end):-1,
        moments:info.sample??(row.time===t&&info.end===row.end?row.moments:undefined)});
      return;
    }
    const target=el(all?'copyStrip':'copy');
    const previous=building;
    if(target.disabled) return;
    target.disabled=true;
    const notify=setTimeout(()=>toast(all?'正在生成分镜图':'正在读取原件'),600);
    try {
      const result=await lens.rpc(op,info);
      if(op==='copy') toast((all?'已复制分镜图':'已复制画面')+'  '+result.width+' × '+result.height);
    } finally {
      clearTimeout(notify);
      if(previous===building || !all) target.disabled=false;
    }
  }
  async function copyOriginal(file) {
    if(!row)return;
    const picked=row;
    await lens.copyOriginal(picked.id,file);
    toast(file?'已复制文件':'已复制路径');
  }
  async function pin() {
    const pinned=await lens.floatWindow();
    press('pin',pinned);
    el('pin').title=pinned?'取消窗口置顶  P':'置顶插件窗口  P';
    el('pin').setAttribute('aria-label',el('pin').title);
    toast(pinned?'窗口已置顶':'已取消窗口置顶');
  }
  function navigate(direction) {
    if(row?.page) return page(row.page+direction);
    if(row?.video) return step(direction);
    gallery.adjust(direction);
  }
  on('reveal',async()=>{if(row){pause();await lens.reveal(row.id);}});
  on('pin',pin);
  on('copyPath',()=>copyOriginal(false));
  on('copyFile',()=>copyOriginal(true));
  on('commands',()=>show('menu',el('menu').hidden));
  document.addEventListener('click',e=>{if(!el('commands').contains(e.target)) show('menu',false);});
  on('split',()=>strip?leave():split());on('leaveStrip',()=>leave());
  on('division',e=>{
    const method=e.target.closest('[data-division]')?.dataset.division;
    if(!method || method===style) return;
    style=method;choose('division','division',style);build();
  });
  on('count',()=>build(),'change');on('replace',replace);
  on('copy',()=>deliver('copy'));on('save',()=>deliver('save'));
  on('copyStrip',()=>deliver('copy',true));on('saveStrip',()=>deliver('save',true));
  on('similar',()=>{if(row){pause();return callbacks.reference?.(point());}});
  function action(key) {
    if(!row) return;
    const actions={
      ' ':toggle,'arrowleft':()=>navigate(-1),'arrowright':()=>navigate(1),
      s:()=>strip?leave():split(),r:()=>el('similar').click(),p:pin,t:cut,i:()=>edge(0),o:()=>edge(1),
      l:()=>{if(range) el('loop').click();},m:silence,z:toggleZoom,
      b:()=>deliver('save',strip), copy:()=>deliver('copy',strip),path:()=>copyOriginal(false),
      enter:()=>strip?replace():toggle(),escape:()=>strip?leave():clearRange(),
      arrowup:()=>strip?chooseSlice(selected-1):gallery.adjust(-1),
      arrowdown:()=>strip?chooseSlice(selected+1):gallery.adjust(1)
    };
    return actions[key]?.();
  }
  window.playerDesk={load,blank,jump:seek,markers(list){if(doc&&row?.video){doc.markers=list;cells();}},get time(){return playhead;},action,leave,pause,bind:handlers=>{callbacks=handlers;},get pending(){return row?{...row,...point(true),end:range?range[1]:0,moments:strip&&slices.length>1?slices.map(s=>s.time):row.moments}:null;},get hasMedia(){return !!row;},get hasRange(){return !!range;},get strip(){return strip;},get item(){return row;}};
})();
