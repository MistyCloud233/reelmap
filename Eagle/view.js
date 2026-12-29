'use strict';
(() => {
  const el = id => document.getElementById(id);
  const mac=/Mac/i.test(navigator.platform);
  const shortcut=text=>mac?text:text.replace(/⇧⌘/g,'Ctrl+Shift+').replace(/⌘(?=[A-Z])/g,'Ctrl+').replace(/⌘/g,'Ctrl');
  if(!mac){
    for(const node of document.querySelectorAll('[title]'))node.title=shortcut(node.title);
    for(const node of document.querySelectorAll('kbd'))node.textContent=shortcut(node.textContent);
  }
  const {icon,setIcon} = window.jjIcons;
  const make = (tag,cls,text) => {
    const node=document.createElement(tag);
    if(cls) node.className=cls;
    if(text!==undefined) node.textContent=text;
    return node;
  };
  const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
  const format = n => Number(n||0).toLocaleString('zh-CN');
  const show = (id,visible) => {el(id).hidden=!visible;};
  const press = (id,on) => el(id).setAttribute('aria-pressed',String(on));
  function choose(id,field,value) {
    for (const e of el(id).querySelectorAll('button')) e.setAttribute('aria-pressed',e.dataset[field]===value?'true':'false');
  }
  function label(id,text) {
    const target=el(id),span=make('span','',text);
    if (target.dataset.icon) target.replaceChildren(icon(target.dataset.icon),span);
    else target.replaceChildren(span);
  }
  function clock(t,places=1) {
    const scale=10**places, ticks=Math.max(0,Math.round(t*scale));
    const h=Math.floor(ticks/scale/3600),m=Math.floor(ticks/scale/60)%60,s=Math.floor(ticks/scale)%60;
    const pad=n=>String(n).padStart(2,'0');
    return (h?pad(h)+':':'')+pad(m)+':'+pad(s)+(places?'.'+String(ticks%scale).padStart(places,'0'):'');
  }
  let noticeTimer;
  function toast(text,delay=2400) {
    clearTimeout(noticeTimer);
    el('toast').textContent=text;
    show('toast',true);
    noticeTimer=setTimeout(()=>show('toast',false),delay);
  }
  const failure = e => toast(e?.message||'操作未能完成，请再试一次。',4200);
  const safe = f => (...args) => {try {Promise.resolve(f(...args)).catch(failure);} catch(e) {failure(e);}};
  const on = (id,f,event='click') => el(id).addEventListener(event,safe(f));
  function drag(surface,move,done) {
    surface.addEventListener('pointerdown',e=>{
      if(e.button!==0) return;
      e.preventDefault();
      surface.setPointerCapture(e.pointerId);
      const target=e.target;
      const change=ev=>move(ev,target);
      const finish=ev=>{
        surface.removeEventListener('pointermove',change);
        surface.removeEventListener('lostpointercapture',finish);
        done?.(ev,target);
      };
      surface.addEventListener('pointermove',change);
      surface.addEventListener('lostpointercapture',finish);
      change(e);
    });
  }

  // Batch nearby thumbnails and discard decoded data when a row leaves the viewport.
  const pending=new Set();
  const lookup=new WeakMap();
  let scheduled=false,busy=false;
  async function flush() {
    scheduled=false;
    if(busy) return;
    const nodes=[];
    for (const node of pending) {
      pending.delete(node);
      if(node.isConnected && !node.hasAttribute('src')) nodes.push(node);
      if(nodes.length>=28) break;
    }
    if(!nodes.length) return;
    busy=true;
    try {
      const data=await lens.rpc('thumbs',{thumbs:nodes.map(x=>lookup.get(x))});
      nodes.forEach((node,i)=>{
        if(node.isConnected && data.images[i]) node.src=data.images[i];
      });
    } catch {/* A library change cancels requests for the previous grid. */}
    finally {busy=false;if(pending.size) schedule();}
  }
  function schedule() {
    if(!scheduled && !busy) {scheduled=true;requestAnimationFrame(flush);}
  }
  const observe=new IntersectionObserver(entries=>{
    for(const e of entries) {
      const node=e.target;
      if(e.isIntersecting) {
        if(!node.hasAttribute('src')) pending.add(node);
      } else {
        pending.delete(node);
        if(node.isConnected) node.removeAttribute('src');
      }
    }
    if(pending.size) schedule();
  },{root:el('scroll'),rootMargin:'350px 0px 400px 0px'});
  function thumb(key,n,immediate=false) {
    const node=make('img');
    node.draggable=false;node.alt='';
    lookup.set(node,{key,n});
    if(immediate) {pending.add(node);schedule();}
    else observe.observe(node);
    return node;
  }
  function nearest(ts,t) {
    if(!ts?.length) return 0;
    let a=0,b=ts.length-1;
    while(a<b) {const m=(a+b)>>1;if(ts[m]<t) a=m+1;else b=m;}
    if(a && t-ts[a-1]<ts[a]-t) return a-1;
    return a;
  }
  const box=el('grid'), scroller=el('scroll');
  let data=[],cards=[],current=-1,sendSelect,sendMore;
  const ratio=record=>record.end>record.time?clamp(record.ratio*2,1.02,3.45):clamp(record.ratio||1,.48,2.45);
  function card(item,nr) {
    const node=make('button','tile'),dual=item.endN>=0 && item.end>item.time;
    node.dataset.index=String(nr);
    node.tabIndex=-1;
    node.title=item.title+(item.video?'  '+item.label:'')+(item.note?'\n'+item.note:'');
    node.setAttribute('aria-label',node.title);
    node.append(thumb(item.key,item.n));
    if(dual) {
      const join=make('i');join.append(icon('arrow'));
      node.append(thumb(item.key,item.endN),join);
    }
    if(item.video || item.page) {
      const text=item.page?'第 '+item.page+' 页':dual?clock(item.time)+' – '+clock(item.end):clock(item.time);
      const badge=make('b');
      if(item.video&&!dual) badge.append(icon('play'));
      badge.append(document.createTextNode(text));node.append(badge);
    }
    const mark=make('span','chooseTile');mark.title='选择画面，用于拼图或导出';mark.append(icon('check'));node.append(mark);
    if(item.note) {
      const caption=make('span','caption');
      caption.append(make('span','',item.note));node.append(caption);
    }
    return node;
  }
  function layout() {
    const width=Math.floor(box.getBoundingClientRect().width),goal=Number(el('density').value),gap=6;
    if(width<=1) return;
    for(let i=0; i<cards.length;) {
      let sum=0,j=i;
      while(j<cards.length) {
        const aspect=ratio(data[j]),next=sum+aspect;
        if(j>i && next*goal+(j-i)*gap>=width &&
            Math.abs((width-(j-i)*gap)/next-goal)>Math.abs((width-(j-i-1)*gap)/sum-goal)) break;
        sum=next;j++;
        if(sum*goal+(j-i-1)*gap>=width) break;
      }
      const maxWidth=width-(j-i-1)*gap;
      const full=maxWidth/sum;
      const last=(j===cards.length && full>goal*1.3);
      const height=Math.round(last ? goal:Math.min(full,goal*1.49));
      let edge=0,s=0;
      for (let k=i;k<j;k++) {
        s+=ratio(data[k]);
        const next=Math.round(last?s*goal:maxWidth*(s/sum));
        cards[k].style.width=(next-edge)+'px';
        cards[k].style.height=height+'px';
        if(data[k].note) cards[k].style.setProperty('--lines',height<125?1:height<185?2:3);
        edge=next;
      }
      i=j;
    }
  }
  const selected = (n,bring=false) => {
    if(current>=0) cards[current]?.removeAttribute('aria-current');
    current=n;
    if(n<0 || !cards[n]) return;
    cards[n].setAttribute('aria-current','true');
    if(bring) cards[n].scrollIntoView({block:'nearest',inline:'nearest'});
  };
  function select(n,bring=false) {
    if(n<0||n>=data.length) return;
    selected(n,bring);
    sendSelect?.(data[n]);
  }
  function append(items,more=false) {
    if(!more) {
      selected(-1);cards=[];data=[];observe.disconnect();box.replaceChildren();scroller.scrollTop=0;
    }
    const pack=document.createDocumentFragment();
    for(const item of items) {
      item.rank=data.length;
      const node=card(item,data.length);
      pack.append(node);
      cards.push(node);data.push(item);
    }
    box.append(pack);
    layout();
    window.picks?.paint();
  }
  function which(row) {return data.findIndex(r=>row.clipID ? row.clipID===r.clipID : r.key===row.key && Math.abs(row.time-r.time)<0.01);}
  function selectPage(key) {selected(data.findIndex(r=>r.key===key),true);}
  function adjust(n) {
    if(!data.length) return;
    if(current+n>=data.length && !el('next').hidden) {
      const next=current+n;
      Promise.resolve(sendMore?.()).then(()=>{if(next<data.length) select(next,true);});
    } else select(clamp(current+n,0,data.length-1),true);
  }
  box.addEventListener('click',e=>{
    const tile=e.target.closest('.tile');
    if(!tile)return;
    const index=+tile.dataset.index;
    if(window.picks?.gesture(e,index,data,current))return;
    window.picks?.anchor(index);
    select(index);
  });
  new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting) && !el('next').hidden) sendMore?.();
  },{root:scroller,rootMargin:'550px'}).observe(el('next'));
  let layoutFrame=0;
  const resize = () => {
    if(layoutFrame) return;
    layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;layout();});
  };
  new ResizeObserver(resize).observe(scroller);
  const size=el('density');
  function displaySize(){
    const value=Number(size.value),lo=Number(size.min),hi=Number(size.max);
    size.style.setProperty('--amount',(100*(value-lo)/(hi-lo))+'%');
    el('shrink').disabled=value<=lo;
    el('enlarge').disabled=value>=hi;
    size.setAttribute('aria-valuetext',value+' 像素');
    resize();
  }
  function adjustSize(value) {
    size.value=String(value);displaySize();store();
  }
  size.addEventListener('input',displaySize);
  size.addEventListener('pointerdown',()=>size.classList.remove('keyFocus'));
  document.addEventListener('keydown',e=>{if(e.key==='Tab'||e.target===size)size.classList.add('keyFocus');},true);
  size.addEventListener('dblclick',()=>adjustSize(177));
  on('shrink',()=>adjustSize(Number(size.value)-24));
  on('enlarge',()=>adjustSize(Number(size.value)+24));
  const bar=el('metaDivider'),metadata=el('metadata');
  let height=0;
  function resizePanel(wanted,save=false){
    if(metadata.hidden||el('viewer').hidden)return;
    const max=Math.max(60,Math.round(Math.min(el('viewer').clientHeight*.55,
      el('canvas').getBoundingClientRect().height+metadata.getBoundingClientRect().height-120)));
    height=wanted>0?clamp(wanted,48,max):0;
    metadata.style.height=height?height+'px':'';
    metadata.style.maxHeight=(height?max:Math.min(max,112))+'px';
    bar.setAttribute('aria-valuemin','48');
    bar.setAttribute('aria-valuemax',String(max));
    bar.setAttribute('aria-valuenow',String(Math.round(metadata.getBoundingClientRect().height)));
    if(save)try{
      if(height)localStorage.setItem('rm-info-height',String(height));
      else localStorage.removeItem('rm-info-height');
    }catch{}
  }
  try{height=Number(localStorage.getItem('rm-info-height'))||0;}catch{}
  const syncPanel=()=>resizePanel(height);
  new ResizeObserver(syncPanel).observe(el('viewer'));
  new MutationObserver(syncPanel).observe(metadata,{attributes:true,attributeFilter:['hidden'],childList:true});
  for(const name of ['player','note','pager','viewer'])
    new MutationObserver(syncPanel).observe(el(name),{attributes:true,attributeFilter:['hidden']});
  drag(bar,e=>{
    document.body.classList.add('verticalDrag');
    resizePanel(Math.max(1,metadata.getBoundingClientRect().bottom-e.clientY-5));
  },()=>{document.body.classList.remove('verticalDrag');resizePanel(height,true);});
  bar.addEventListener('dblclick',()=>resizePanel(0,true));
  bar.addEventListener('keydown',e=>{
    if(!['ArrowUp','ArrowDown','Home','End','Enter'].includes(e.key))return;
    e.stopPropagation();e.preventDefault();
    const current=metadata.getBoundingClientRect().height;
    resizePanel(e.key==='Home'?48:e.key==='End'?1e4:e.key==='Enter'?0:current+(e.key==='ArrowUp'?16:-16),true);
  });
  function fraction(pos=0.535) {
    const w=window.innerWidth,f=clamp(pos,414/w,1-409/w);
    document.documentElement.style.setProperty('--split',(f*100)+'%');
    return f;
  }
  let last=.535;
  try {
    const old=Number(localStorage.getItem('jj-columns'));
    if(old>=.2 && old<=.8) last=old;
    const density=Number(localStorage.getItem('jj-size'));
    if(density>=115&&density<=260) el('density').value=String(density);
  } catch {}
  displaySize();fraction(last);
  window.addEventListener('resize',()=>fraction(last));
  function store() {
    try {
      localStorage.setItem('jj-columns',String(last));
      localStorage.setItem('jj-size',el('density').value);
    } catch {}
  }
  drag(el('divider'),e=>{
    document.body.classList.add('resizing');last=fraction(e.clientX/window.innerWidth);
  },()=>{document.body.classList.remove('resizing');store();});
  el('density').addEventListener('change',store);
  el('divider').addEventListener('dblclick',()=>{last=fraction();store();});
  el('divider').addEventListener('keydown',e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.stopPropagation();e.preventDefault();
      last=fraction(last+(e.key==='ArrowRight'?.025:-.025));store();
    }
  });
  const gallery={
    append,adjust,select,selected,selectPage,which,layout,
    bind(selectAction,nextAction) {sendSelect=selectAction;sendMore=nextAction;},
    get selectedItem(){return data[current];},
    get length(){return data.length;}, at(index){return data[index];}
  };
  window.jj={shortcut,el,make,icon,setIcon,clamp,format,show,press,choose,label,clock,toast,failure,safe,on,drag,thumb,nearest,gallery};
})();
