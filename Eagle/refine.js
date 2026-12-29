'use strict';
(() => {
  const {el,make,show,press,on,choose,format,icon}=window.jj;
  const fields=['folderText','tagText','tagLogic','recursive','recent','minDuration','maxDuration','rating','site','hasNote'];
  const initial=()=>({folders:[],tags:[],formats:[],logic:'all',recursive:true,aspect:'all',min:'',max:'',days:0,rating:0,site:'',note:'',color:''});
  let applied=initial(),draft,records=null,shelves=[],tags,formats;
  let scope,change,source=0,showingBoard=false;
  const aspects={all:'不限',wide:'横向',tall:'竖向',square:'方形'};
  const sum=group=>group.reduce((n,s)=>n+s.length,0);
  const active=d=>sum([d.folders,d.tags,d.formats])+Number(d.aspect!=='all')+Number(!!(d.min||d.max))+Number(!!d.days)+Number(!!d.rating)+Number(!!d.site)+Number(!!d.note)+Number(!!d.color);
  const clean=s=>String(s).normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  const uncategorized='',untagged='';
  const colors=[['红','#dc4145'],['橙','#f1963d'],['黄','#f6d344'],['绿','#62ad57'],['青','#34b6ae'],['蓝','#367dd6'],['紫','#8354bb'],['粉','#e57aae'],['棕','#86583d'],['黑','#191919'],['灰','#949494'],['白','#ffffff']];
  const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const hexColor=c=>'#'+c.map(n=>n.toString(16).padStart(2,'0')).join('');
  function hsv(c){
    const [r,g,b]=c,min=Math.min(...c),v=Math.max(...c),d=v-min;
    const h=!d?0:((r===v?(g-b)/d:g===v?2+(b-r)/d:4+(r-g)/d)*60+360)%360;
    return [h,v?d/v:0,v/255];
  }
  function similar(a,b) {
    const [h,s,v]=hsv(a),[k,t,w]=hsv(b);
    if(s<.13)return (t<.155||w<.19)&&Math.abs(w-v)<(v<.2?.16:v>.89?.19:.25);
    const delta=Math.abs(h-k);
    return t>.18&&w>.18&&Math.min(delta,360-delta)<21&&Math.abs(v-w)<.43&&Math.abs(s-t)<.55;
  }
  function swatches(){
    el('colors').replaceChildren();
    for(const [name,hex] of colors) {
      const b=make('button','swatch');b.type='button';b.title=name+'色';b.setAttribute('aria-label',b.title);
      b.style.background=hex;b.setAttribute('aria-pressed',String(hex===draft.color));
      b.addEventListener('click',()=>{draft.color=hex===draft.color?'':hex;swatches();count();});
      el('colors').append(b);
    }
    if(draft.color)el('customColor').value=draft.color;
    el('customColor').classList.toggle('chosen',!!draft.color&&!colors.some(x=>x[1]===draft.color));
  }
  on('noColor',()=>{draft.color='';swatches();count();});
  on('customColor',()=>{draft.color=el('customColor').value;swatches();count();},'input');
  const matches=(row,d)=>{
    if(d.folders.length&&!d.folders.some(id=>id===uncategorized?!row.folders.length:(d.recursive?row.parents:row.folders).includes(id)))return false;
    if(d.tags.length) {
      const contains=tag=>tag===untagged?!row.tags.length:row.tags.includes(tag);
      if(d.logic==='all'?!d.tags.every(contains):d.logic==='any'?!d.tags.some(contains):d.tags.some(contains))return false;
    }
    if(d.site&&(row.site||'missing')!==d.site)return false;
    if(d.note==='noted'&&!row.noted || d.note==='timed'&&!row.markers?.length || d.note==='none'&&row.noted)return false;
    if(d.color&&!row.palette?.some(c=>similar(rgb(d.color),c)))return false;
    if(d.formats.length&&!d.formats.includes(row.ext))return false;
    if(d.days&&row.added<Date.now()/1000-d.days*86400)return false;
    if(d.rating===-1?row.star>0:d.rating>0&&(row.star||0)<d.rating)return false;
    if((d.min||d.max)&&(row.kind!=='video'||row.duration<Number(d.min)||d.max&&row.duration>Number(d.max)))return false;
    if(d.aspect!=='all') {
      const ratio=row.w>0&&row.h>0?row.w/row.h:1;
      if(d.aspect!==(ratio>1.05?'wide':ratio<.95?'tall':'square'))return false;
    }
    return true;
  };
  function subset(d,preview=false){
    const context=scope();
    if(!active(d)&&!preview)return context.ids;
    if(!records)return [];
    const ids=context.ids?new Set(context.ids):null;
    return records.filter(r=>(!ids||ids.has(r.id))&&(!preview||context.kind==='all'||context.kind===r.kind)&&matches(r,d)).map(r=>r.id);
  }
  const tally=(m,k)=>m.set(k,(m.get(k)||0)+1);
  async function refresh(){
    const epoch=++source;
    records=null;
    const data=await lens.rpc('facets');
    if(epoch!==source)return;
    const folders=new Map(data.folders.map(s=>[s.id,{...s,count:0,depth:0}]));
    const unfiled={id:uncategorized,path:'未归类',name:'未归类',count:0,depth:0};
    tags=new Map();formats=new Map();
    for(const r of data.rows){
      const parents=new Set();
      for(const id of r.folders) {
        let f=folders.get(id);
        while(f&&!parents.has(f.id)) {parents.add(f.id);f=folders.get(f.parent);}
      }
      r.parents=Array.from(parents);
      for(const id of r.parents)folders.get(id).count++;
      if(!r.folders.length)unfiled.count++;
      for(const t of new Set(r.tags))tally(tags,t);
      if(!r.tags.length)tally(tags,untagged);
      tally(formats,r.ext);
    }
    shelves=Array.from(folders.values()).filter(s=>s.count>0);
    for(const s of shelves)s.depth=Math.min(5,s.path.split(' / ').length-1);
    if(unfiled.count)shelves.unshift(unfiled);
    tags=Array.from(tags.entries()).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
    formats=Array.from(formats.entries()).sort((a,b)=>b[1]-a[1]);
    records=data.rows;
    const sites=new Map();
    for(const item of records)tally(sites,item.site||'missing');
    const sourceSelect=el('site');
    sourceSelect.replaceChildren(new Option('全部来源',''));
    for(const [name,count] of Array.from(sites.entries()).sort((a,b)=>b[1]-a[1])){
      const label=name==='missing'?'无来源网址':name.replace(/^www\./,'');
      sourceSelect.append(new Option(label+'  '+format(count),name));
    }
    show('starPicker',true);
    for(const item of records){
      if(window.picks?.ratings[item.id]!==undefined)item.star=window.picks.ratings[item.id];
      if(window.picks?.notes[item.id]?.length){item.noted=true;item.markers=window.picks.notes[item.id].map(n=>n.duration).concat(item.markers||[]);}
    }
    chips();
  }
  const toggle=(list,key)=>{const i=list.indexOf(key);if(i<0)list.push(key);else list.splice(i,1);};
  function list(type,items,text){
    const node=el(type+'List'),query=clean(text),chosen=draft[type+'s'];
    const fragment=document.createDocumentFragment();
    let visible=0;
    for(const item of items) {
      if(query&&!clean(item.path).includes(query))continue;
      const label=make('label','facet');
      label.style.paddingLeft=(query?6:6+item.depth*13)+'px';
      label.title=item.path;
      const box=make('input');box.type='checkbox';box.checked=chosen.includes(item.id);
      box.dataset.value=item.id;
      box.addEventListener('change',()=>{toggle(chosen,item.id);count();});
      label.append(box,make('span','',query?item.path:item.name),make('small','',format(item.count)));
      fragment.append(label);visible++;
    }
    if(!visible)fragment.append(make('p','quiet',query?'没有匹配的选项':'暂无可用选项'));
    node.replaceChildren(fragment);node.scrollTop=0;
  }
  function folders(){list('folder',shelves,el('folderText').value);}
  function labels(){list('tag',tags.map(([id,count])=>({id,count,name:id||'无标签',path:id||'无标签',depth:0})),el('tagText').value);}
  function describe(id) {
    const row=records?.find(entry=>entry.id===id);
    if(!row)return {folders:[]};
    return {format:row.ext,folders:row.folders.map(key=>shelves.find(f=>f.id===key)).filter(Boolean)};
  }
  function read(){
    draft.recursive=el('recursive').checked;
    draft.logic=el('tagLogic').value;
    draft.days=Number(el('recent').value);
    draft.min=el('minDuration').value;draft.max=el('maxDuration').value;
    draft.rating=Number(el('rating').value);
    draft.site=el('site').value;draft.note=el('hasNote').value;
  }
  function count(){
    read();
    const bad=draft.min!==''&&draft.max!==''&&Number(draft.max)<Number(draft.min);
    el('applyFilters').disabled=bad;
    const n=subset(draft,true).length;
    el('matchCount').textContent=bad?'最长时间不能小于最短时间':format(n)+' 份素材符合条件';
  }
  function draw(){
    el('recursive').checked=draft.recursive;el('tagLogic').value=draft.logic;
    el('recent').value=String(draft.days);el('rating').value=String(draft.rating);
    el('site').value=draft.site;el('hasNote').value=draft.note;swatches();
    el('minDuration').value=draft.min;el('maxDuration').value=draft.max;
    el('folderText').value=el('tagText').value='';
    folders();labels();
    choose('aspect','aspect',draft.aspect);
    const choices=el('formatList');choices.replaceChildren();
    for(const [ext,n] of formats) {
      const item=make('button','',ext.toUpperCase());item.type='button';
      item.dataset.ext=ext;item.title=format(n)+' 份素材';
      item.setAttribute('aria-pressed',String(draft.formats.includes(ext)));
      item.addEventListener('click',()=>{
        toggle(draft.formats,ext);item.setAttribute('aria-pressed',String(draft.formats.includes(ext)));
        count();
      });
      choices.append(item);
    }
    count();
  }
  function chips(){
    const target=el('activeFilters'),a=applied,n=active(a);
    const button=el('filter');button.title=n?'已应用 '+n+' 项筛选条件':'高级搜索';
    button.setAttribute('aria-label',button.title);press('filter',!!n);
    target.replaceChildren();
    show('activeFilters',!!n&&!showingBoard);
    if(!n)return;
    const entries=[];
    function chip(title,remove,detail=title){
      const t=make('button','tag');t.title='移除条件「'+detail+'」';
      t.append(make('span','',title),icon('x'));
      t.addEventListener('click',()=>{remove();chips();change();});entries.push(t);
    }
    for(const value of a.folders){
      const f=shelves.find(x=>x.id===value);
      chip(f?.name||'已移除的文件夹',()=>toggle(a.folders,value),f?.path);
    }
    for(const value of a.tags)chip((a.logic==='none'?'排除 ':'')+(value||'无标签'),()=>toggle(a.tags,value));
    for(const value of a.formats)chip(value.toUpperCase(),()=>toggle(a.formats,value));
    if(a.aspect!=='all')chip(aspects[a.aspect],()=>a.aspect='all');
    if(a.site)chip(a.site==='missing'?'无来源网址':a.site.replace(/^www\./,''),()=>a.site='');
    if(a.note)chip({noted:'有备注或标注',none:'无备注和标注',timed:'有时间标注'}[a.note],()=>a.note='');
    if(a.color){
      const shade=a.color;
      chip(colors.find(c=>c[1]===shade)?.[0]||shade,()=>a.color='');
      const spot=make('i','colorDot');spot.style.background=shade;entries.at(-1).prepend(spot);
    }
    if(a.days)chip('最近 '+a.days+' 天',()=>a.days=0);
    if(a.rating)chip(a.rating===-1?'未评分':a.rating===5?'5 星':'至少 '+a.rating+' 星',()=>a.rating=0);
    if(a.min||a.max)chip((a.min&&a.max?a.min+' 至 '+a.max:a.min?'不少于 '+a.min:'不超过 '+a.max)+' 秒',()=>{a.min=a.max='';});
    target.append(...entries.slice(0,3));
    if(entries.length>3) {
      const more=make('button','tag','另有 '+(entries.length-3)+' 项');
      more.addEventListener('click',()=>button.click());target.append(more);
    }
    const clear=make('button','clearTags','清除');clear.addEventListener('click',()=>{reset();change();});
    target.append(clear);
  }
  function reset(clearOptions=false){
    applied=initial();
    if(clearOptions){++source;records=null;shelves=[];}
    chips();
  }
  on('filter',async()=>{
    if(!records)await refresh();
    draft=structuredClone(applied);draw();
    el('advanced').showModal();el('folderText').focus();
  });
  on('cancelFilter',()=>el('advanced').close());
  on('clearFilters',()=>{draft=initial();draw();});
  on('advancedForm',event=>{
    event.preventDefault();
    if(el('applyFilters').disabled)return;
    read();applied=draft;chips();el('advanced').close();change();
  },'submit');
  on('folderText',folders,'input');on('tagText',labels,'input');
  for(const id of fields.slice(2))on(id,count,'input');
  on('aspect',e=>{
    const val=e.target.closest('[data-aspect]')?.dataset.aspect;
    if(val){draft.aspect=val;choose('aspect','aspect',val);count();}
  });
  let key='',preferred='';
  function order(mode,ranked,kind,board) {
    showingBoard=board;show('activeFilters',!board&&!!active(applied));
    show('sorting',!board);
    if(board)return 'original';
    const group=ranked?mode==='words'?'words':'scene':'browse';
    const video=kind==='video'||mode==='sequence';
    if(key!==group+video) {
      key=group+video;
      const choices=group==='words'?[['score','匹配度']]:group==='scene'?[['diverse','不同来源优先'],['score','相似度最高']]:[];
      choices.push(['new','最近添加'],['old','最早添加'],['name','名称'],['rating','评分最高'],['pixels','分辨率最高']);
      if(video)choices.push(['short','时长最短'],['long','时长最长']);
      const picker=el('order');picker.replaceChildren();
      for(const [value,title] of choices){const opt=make('option','',title);opt.value=value;picker.append(opt);}
      if(preferred&&choices.some(([v])=>v===preferred))picker.value=preferred;
      else preferred='';

    }
    const order=el('order');
    order.title='排序方式为'+order.selectedOptions[0].textContent+(group==='scene'?'，最多显示 180 项':'');
    return order.value;
  }
  on('order',()=>{preferred=el('order').value;change();},'change');
  window.refinement={
    bind(model,action){scope=model;change=action;},
    async apply(field,v){
      if(!records)await refresh();
      if(field==='color')applied.color=hexColor(v);
      if(field==='site')applied.site=v;
      if(field==='format')applied.formats=[v];
      if(field==='folder')applied.folders=[v];
      if(field==='tag'){
        if(applied.logic==='none'){applied.logic='all';applied.tags=[];}
        if(!applied.tags.includes(v))applied.tags.push(v);
      }
      chips();change();
    },
    commented(id,t){const row=records?.find(r=>r.id===id);if(row){row.noted=true;(row.markers??=[]).push(t);}},
    mark(id,stars){const row=records?.find(r=>r.id===id);if(row)row.star=stars;},
    reset,refresh,order,describe,get rows(){return records||[];},ids:()=>subset(applied),get value(){return applied;},
    get active(){return !!active(applied);}
  };
})();
