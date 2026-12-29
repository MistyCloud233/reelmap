'use strict';
(() => {
  // These are comparison prompts, not defaults. A prompt needs evidence in
  // this library to qualify. Do not persist the assignments or write tags.
  const subjects=[
    ['字体海报','a typography poster with large lettering','海报|招贴|海報|poster'],
    ['书籍装帧','book cover design and book binding','书籍|书封|書籍|装帧|封面|book cover'],
    ['杂志跨页','open magazine editorial spread','杂志|杂誌|刊物|跨页|内页|editorial'],
    ['手写汉字','handwritten Chinese calligraphy letters','书法|手写|毛笔|calligraphy'],
    ['标志设计','brand identity logo on a plain background','标志|商标|logo|标识设计'],
    ['包装设计','product box packaging design','包装|packaging'],
    ['插画','colorful drawn illustration','插画|插圖|illustration'],
    ['几何图形','flat abstract geometric shapes','几何|图形构成|geometry'],
    ['信息图表','an infographic with charts and diagrams','信息图|数据可视化|图表|infographic'],
    ['界面设计','mobile application user interface screen','界面|网页|交互设计|网页设计|\\bui\\b'],
    ['产品摄影','studio product photography','产品摄影|静物|产品图|product design'],
    ['展览现场','art gallery exhibition installation','展览|展陈|装置|exhibition'],
    ['建筑立面','exterior architecture facade photography','立面|建筑摄影|facade'],
    ['建筑轴测图','architectural axonometric drawing','轴测|轴侧图|等距视图|axonometric'],
    ['建筑平面图','architectural floor plan drawing','平面图|户型图|floor plan'],
    ['室内空间','interior of a furnished room','室内|interior'],
    ['城市街道','urban street with buildings','街道|城市街景|街拍|street'],
    ['自然风景','photograph of a natural landscape','风景|山水|景观摄影|landscape'],
    ['人像摄影','portrait photograph of a person','肖像|人像|portrait'],
    ['服装造型','fashion photography with clothing','服装|服饰|时装|fashion'],
    ['植物','green leaves flowers and plants','植物|花卉|植物摄影|botanical'],
    ['食物摄影','a photograph of food on a table','食物|美食|餐饮|food photography'],
    ['黑白摄影','black and white photography','黑白摄影|monochrome photography'],
    ['手在翻书','hands turning the pages of a book','翻页|翻书|翻動|翻动|page turn']
  ];
  const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/\s+/g,'').trim();
  const names=subjects.map(([name,,pattern])=>[name,new RegExp(pattern,'i')]);
  const ignored=/^(?:未归类|未分类|默认|资料|来源|平台|作者|地区|待整理|已整理|设计|参考|收藏|图片|文档|视频|摄影|作品|素材|小红书|灵感|海报设计类|示例|分享|合集|样例|其他|分类|格式|未命名|全部|杂项|design|image|video|pdf|mp4|jpg|png)$/i;
  function useful(tag,wordMode){
    const raw=String(tag||'').trim();
    if(/^(?:来源|平台|网址|作者|下载|站点|年份|格式|媒介|媒介类型|文件类型|地区|地區|渠道|状态)(?:[-_：:\s]|$)/.test(raw))return '';
    const term=wordMode?raw:raw.replace(/^(?:媒介|专题|类型|主题|形式|风格|类别|内容|分类|用途|项目)[\-_:：\s]+/,'').replace(/[-_]/g,' ').trim();
    if(!wordMode&&/^(专题|分类|类型|主题|平面|来源|渠道|媒介|形式|风格|类别|内容|用途|项目|品牌)\s/.test(term))return '';
    if(term.length<2||term.length>18||ignored.test(term)||!/[a-z\p{L}]/iu.test(term)||/[<>\/\\@?#=]|:\/\//.test(term))return '';
    return term;
  }
  function entry(mode,q,after=''){
    if(!['scene','words','sequence'].includes(mode)||typeof q!=='string'||typeof after!=='string')return null;
    q=q.trim();after=mode==='sequence'?after.trim():'';
    if(!q||q.length>150||after.length>150||mode==='sequence'&&!after)return null;
    return {mode,q,after};
  }
  const id=item=>JSON.stringify([item.mode,normalize(item.q),normalize(item.after)]);
  const label=item=>item.after?item.q+' → '+item.after:item.q;
  function append(list,item){
    return item?[item,...list.filter(other=>id(item)!==id(other))].slice(0,24):list;
  }
  function visualLeaders(ids,columns) {
    const assignments=new Map();
    if(!ids.length||columns.length<3||columns.some(c=>c.length!==ids.length))return assignments;
    // Compare prompts for each picture. Avoid a vote for flat or ambiguous scores.
    for(let n=0;n<ids.length;n++){
      let sum=0,sq=0,max=-Infinity,k=0;
      for(const [i,col] of columns.entries()){
        const v=col[n];sum+=v;sq+=v*v;
        if(v>max){max=v;k=i;}
      }
      const mean=sum/columns.length,sd=Math.sqrt(Math.max(0,sq/columns.length-mean*mean));
      if(sd>0&&max-mean>sd*1.25&&subjects[k])assignments.set(ids[n],subjects[k][0]);
    }
    return assignments;
  }
  function concept(s){
    return normalize(s).replace(/书籍(?:设计|装帧)|装帧设计/g,'书籍').replace(/标志设计|logo设计|品牌标志/g,'标志')
      .replace(/字体设计|字体排印|文字设计/g,'字体').replace(/设计$/,'').replace(/^(?:平面|视觉)设计$/,'平面');
  }
  function recommend(rows,{mode='scene',kind='all',ids,query='',top=[],visual=new Map()}={}){
    const limit=ids?new Set(ids):null,prioritized=new Set(top.slice(0,24)),words=mode==='words';
    const votes=new Map(),unique=new Set();
    let pool=0;
    for(const r of rows){
      if(unique.has(r.id)||limit&&!limit.has(r.id)||mode==='sequence'&&r.kind!=='video'||kind!=='all'&&mode!=='sequence'&&kind!==r.kind)continue;
      unique.add(r.id);pool++;
      const labels=new Map();
      const mark=(name,value)=>{
        const key=normalize(name);
        if(!key||key===normalize(query))return;
        const old=labels.get(key);
        if(!old||value>old.value)labels.set(key,{name,value});
      };
      for(const tag of r.tags||[])mark(useful(tag,words),1);
      if(!words){
        const title=[r.title,...(r.tags||[])].join(' ');
        for(const [name,pattern] of names)if(pattern.test(title))mark(name,1.1);
        if(visual.has(r.id))mark(visual.get(r.id),1.6);
      }
      for(const [key,item] of labels) {
        const bucket=votes.get(key)||{name:item.name,count:0,weight:0,near:0};
        bucket.count++;bucket.weight+=item.value;
        if(prioritized.has(r.id))bucket.near++;
        votes.set(key,bucket);
      }
    }
    if(!pool)return [];
    const minimum=pool<=4?1:2;
    const ranked=Array.from(votes.values()).filter(v=>v.count>=minimum||v.near>=2);
    const score=v=>Math.log1p(v.weight)+Math.log1p(v.near)*1.7+(query&&normalize(v.name).includes(normalize(query))?2:0);
    ranked.sort((a,b)=>score(b)-score(a)||a.name.localeCompare(b.name,'zh'));
    const list=[];
    const add=(q,after='')=>{
      const option=entry(mode,q,after);
      if(option&&!list.some(x=>id(x)===id(option)))list.push(option);
    };
    for(const {name} of ranked) {
      if(mode==='sequence'){
        if(/书|翻页|杂志|封面|跨页|印刷/.test(name))add('合上的书','打开的书页');
        else if(/建筑|街道|室内|展览|城市/.test(name))add('街道上的建筑','室内空间');
        else if(/人像|人物|服装/.test(name))add('人物全身','面部特写');
        else if(/产品|包装|食物/.test(name))add('产品全貌','局部特写');
        else if(/字体|海报|插画|图形|标志|设计|手写/.test(name))add('局部特写',name);
      }else if(!list.some(x=>concept(x.q).includes(concept(name))||concept(name).includes(concept(x.q))))add(name);
      if(list.length>=24)break;
    }
    return list;
  }
  const core={subjects,entry,id,append,visualLeaders,recommend};
  if(typeof window==='undefined'){module.exports=core;return;}
  const {el,make,show,icon,on}=window.jj;
  const panel=el('suggestions'),fields=[el('query'),el('after')];
  let actions,storage='',history=[],active=-1,ready=[],generation=0,batch=0;
  let queued,probeTimer,visual=new Map(),buttons=[],lastField,edited=false,confirmed=false;
  const isOpen=()=>!panel.hidden;
  function persist(){
    if(!storage)return;
    try{if(history.length)localStorage.setItem(storage,JSON.stringify(history));else localStorage.removeItem(storage);}catch{}
  }
  function close(){
    clearTimeout(queued);active=-1;show('suggestions',false);
    for(const field of fields){field.setAttribute('aria-expanded','false');field.removeAttribute('aria-activedescendant');}
  }
  function reset(key=''){
    generation++;clearTimeout(probeTimer);close();
    history=[];visual=new Map();ready=[];edited=false;confirmed=false;
    storage=key?'reelmap.recent.'+key:'';
    if(storage)try{
      const data=JSON.parse(localStorage.getItem(storage)||'[]');
      if(Array.isArray(data))history=data.slice(0,24).map(x=>entry(x?.mode,x?.q,x?.after)).filter(Boolean);
    }catch{}
    el('historyList').replaceChildren();el('examplesList').replaceChildren();
  }
  function remember(force=false){
    if(!storage||!actions||(!force&&(!edited||!confirmed)))return;
    const {mode,disabled}=actions.state();
    if(disabled)return;
    const item=entry(mode,fields[0].value,fields[1].value);
    if(item){history=append(history,item);persist();edited=false;}
  }
  function place(){
    const box=el('search').getBoundingClientRect();
    panel.style.left=box.left+'px';panel.style.top=(box.bottom+7)+'px';
    panel.style.width=box.width+'px';
  }
  function select(item){
    close();edited=false;confirmed=false;
    actions.choose(item);history=append(history,item);persist();
    fields.forEach(x=>x.blur());
  }
  function put(target,item,recent){
    const name=label(item);
    const box=make('div','suggestion');
    const button=make('button','queryChoice',name);
    button.id='suggested-'+buttons.length;button.type='button';button.title=name;
    button.addEventListener('click',()=>select(item));
    buttons.push(button);box.append(button);
    if(recent){
      const del=make('button','deleteQuery');
      del.title='删除「'+name+'」';del.setAttribute('aria-label',del.title);del.append(icon('x'));
      del.addEventListener('click',()=>{
        history=history.filter(prev=>id(prev)!==id(item));persist();edited=false;render();
      });box.append(del);
    }
    target.append(box);
  }
  function render(){
    const ctx=actions.state();
    if(!lastField||ctx.disabled)return close();
    const recent=history.filter(x=>x.mode===ctx.mode).slice(0,6);
    const prior=new Set(recent.map(id));
    const results=ready.filter(item=>!prior.has(id(item))&&(ctx.mode!=='scene'||!recent.some(x=>concept(x.q)===concept(item.q))));
    if(!results.length&&!recent.length)return close();
    show('suggestions',true);place();
    active=-1;buttons=[];lastField.setAttribute('aria-expanded','true');
    lastField.removeAttribute('aria-activedescendant');
    const a=el('historyList'),b=el('examplesList');a.replaceChildren();b.replaceChildren();
    show('recentQueries',!!recent.length);show('recommendations',!!results.length);
    for(const item of recent)put(a,item,true);
    const per=ctx.mode==='sequence'?3:6;
    if(batch*per>=results.length)batch=0;
    for(const item of results.slice(batch*per,batch*per+per))put(b,item,false);
    show('another',results.length>per);
    el('another').onclick=()=>{batch=(batch+1)%Math.ceil(results.length/per);render();};
  }
  function open(field){
    if(!actions||!storage||!fields.includes(field)||actions.state().disabled)return;
    lastField=field;batch=0;clearTimeout(queued);
    const ctx=actions.state();
    ready=recommend(window.refinement.rows,{...ctx,visual});
    render();
  }
  function keys(e){
    if(!isOpen()||e.isComposing)return false;
    if(e.key==='Escape'){close();return true;}
    if(e.key==='Enter'&&active>=0){buttons[active].click();return true;}
    if(['ArrowDown','ArrowUp'].includes(e.key)&&buttons.length){
      active=active<0?(e.key==='ArrowDown'?0:buttons.length-1):(active+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
      buttons.forEach((b,i)=>b.classList.toggle('highlight',i===active));
      lastField.setAttribute('aria-activedescendant',buttons[active].id);
      buttons[active].scrollIntoView({block:'nearest'});return true;
    }
    if(e.key==='Tab'){close();return false;}
    return false;
  }
  function schedule(apple,enabled){
    const turn=++generation;clearTimeout(probeTimer);
    visual=new Map();
    if(!enabled)return;
    // Small bursts leave priority to interactive searches and indexing.
    const scores=[];let ids;
    const run=async()=>{
      if(generation!==turn||!actions)return;
      if(actions.busy()){probeTimer=setTimeout(run,1200);return;}
      try{
        const prompts=subjects.slice(scores.length,scores.length+(apple?4:2)).map(x=>x[apple?0:1]);
        const out=await window.lens.rpc('topics',{topics:prompts});
        if(turn!==generation||!out.ids.length||out.scores.length!==prompts.length)return;
        if(ids&&out.ids.some((id,n)=>id!==ids[n]))return;
        ids=out.ids;scores.push(...out.scores);
        if(scores.length<subjects.length){probeTimer=setTimeout(run,100);return;}
        visual=visualLeaders(ids,scores);
        if(isOpen()&&active<0&&!panel.matches(':hover'))open(lastField);
      }catch{/* Metadata suggestions remain useful when a model is unavailable. */}
    };
    probeTimer=setTimeout(run,1400);
  }
  for(const field of fields){
    field.setAttribute('aria-controls','suggestions');field.setAttribute('aria-expanded','false');
    field.addEventListener('focus',()=>open(field));
    field.addEventListener('click',()=>open(field));
    field.addEventListener('blur',()=>{
      clearTimeout(queued);queued=setTimeout(()=>{
        if(fields.includes(document.activeElement)||panel.contains(document.activeElement))return;
        remember();close();
      },0);
    });
  }
  panel.addEventListener('mousedown',e=>{if(e.target.closest('button'))e.preventDefault();});
  document.addEventListener('pointerdown',e=>{if(!panel.contains(e.target)&&!fields.includes(e.target)){remember();close();}},true);
  window.addEventListener('blur',close);
  window.addEventListener('resize',()=>{if(isOpen())place();});
  on('clearHistory',()=>{
    const mode=actions.state().mode;
    history=history.filter(x=>x.mode!==mode);edited=false;persist();batch=0;render();
  });
  window.reelmapSuggestions={
    bind(callbacks){actions=callbacks;},reset,schedule,open,close,keys,remember,
    changed(){edited=true;confirmed=false;close();},
    result(ok){confirmed=!!ok;},
    get evidence(){return visual.size;}
  };
})();
