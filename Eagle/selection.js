'use strict';
(() => {
  const {el,make,format,show,toast,icon,press,on,clock,safe,gallery}=window.jj;
  let entries=[],anchor=-1,serial=0,watch,changing=false,metadata=null,version=0,active=null;
  const ratings=Object.create(null),notes=Object.create(null);
  const id=x=>[x.key,x.stamp,Math.round((x.time||0)*1000),Math.round((x.end||0)*1000)].join('/');
  function paint(){
    const selected=new Set(entries.map(id));
    for(const node of el('grid').children){
      const item=gallery.at(+node.dataset.index);
      const state=!!(item&&selected.has(id(item)));
      node.classList.toggle('chosen',state);
      node.setAttribute('aria-pressed',String(state));
      node.querySelector('.chooseTile').title=state?'取消选择':'选择画面，用于拼图或导出';
    }
    show('book',entries.length>0);
    el('book').querySelector('span').textContent='已选 '+format(entries.length)+' 项';
    el('contact').disabled=entries.length<2||entries.length>48;
    el('contact').title=entries.length<2?'至少要选两项':entries.length>48?'拼图最多容纳 48 项':'按当前顺序复制所选画面';
    if(el('bookbar').hidden)return;
    const n=entries.findIndex(x=>x.clipID===gallery.selectedItem?.clipID);
    el('earlier').disabled=n<1;el('later').disabled=n<0||n===entries.length-1;
  }
  function insert(item,always=false){
    if(!item)return;
    const idx=entries.findIndex(e=>id(e)===id(item));
    if(idx>=0) {
      if(item.moments?.length&&JSON.stringify(item.moments)!==JSON.stringify(entries[idx].moments)){
        entries[idx].moments=item.moments.slice();return;
      }
      if(!always)entries.splice(idx,1);
    } else entries.push({...item,clipID:'pick-'+(++serial),note:item.note||''});
  }
  function changed(wanted,inform=false) {
    paint();watch?.change(wanted);
    if(inform)toast(entries.length?'已选 '+format(entries.length)+' 项':'已取消选择');
  }
  function add(item){
    insert(item);changed(item,true);
  }
  function gesture(e,index,data,current){
    if(e.shiftKey){
      const a=anchor>=0&&anchor<data.length?anchor:Math.max(0,current);
      for(let n=Math.min(index,a);n<=Math.max(index,a);n++)insert(data[n],true);
      changed();return true;
    }
    if(e.metaKey||e.ctrlKey||e.target.closest('.chooseTile')){
      anchor=index;insert(data[index]);changed();return true;
    }
    return false;
  }
  function shift(d){
    const item=gallery.selectedItem,k=entries.findIndex(e=>e.clipID===item?.clipID),j=k+d;
    if(k<0||!entries[j])return;
    [entries[k],entries[j]]=[entries[j],entries[k]];
    changed(item);
  }
  on('earlier',()=>shift(-1));on('later',()=>shift(1));
  on('clearPicks',()=>{entries=[];changed();});
  on('removeClip',()=>{const key=gallery.selectedItem?.clipID;entries=entries.filter(x=>x.clipID!==key);changed();});
  const chosen=()=>entries.map(({key,stamp,time,end,note,moments})=>({key,stamp,time:time||0,end:end||undefined,note,moments}));
  async function output(sheet) {
    const button=el(sheet?'contact':'manage');
    if(button.disabled||!entries.length)return;
    window.playerDesk.pause();button.disabled=true;
    const timer=setTimeout(()=>toast(sheet?'正在生成拼图':'正在准备导出'),640);
    try {
      const result=sheet?await lens.rpc('contact',{chosen:chosen()}):await lens.exportItems(chosen());
      if(result)toast(sheet?'已复制拼图  '+result.width+' × '+result.height:'已导出 '+format(result.count)+' 项到「'+result.name+'」');
    } finally {clearTimeout(timer);button.disabled=false;paint();}
  }
  on('contact',()=>output(true));on('manage',()=>output(false));
  function rateUI(value) {
    const target=el('rate');
    target.classList.toggle('filled',value>0);
    target.title=value?'Eagle 评分为 '+value+' 星，点击修改':'在 Eagle 中评分';
    target.setAttribute('aria-label',target.title);
    target.setAttribute('data-star',value||'');
    for(const [i,b] of [...el('stars').children].entries()){
      b.classList.toggle('filled',i<value);
      b.setAttribute('aria-pressed',String(i+1===value));
    }
    el('unrate').disabled=!value;
  }
  async function rate(n){
    if(!metadata||changing)return;
    changing=true;
    const item=metadata,rev=version;
    try{
      const result=await lens.rate(item.id,n,item.star);
      ratings[item.id]=result;
      refinement.mark(item.id,result);
      if(rev===version){item.star=result;rateUI(result);}
      show('ratingPop',false);
      toast(result?'Eagle 评分已设为 '+result+' 星':'已清除 Eagle 评分');
      watch?.rating();
    } catch(e){if(rev===version)await readMeta();throw e;}
    finally{changing=false;}
  }
  for(let i=1;i<=5;i++){
    const button=make('button','icon');
    button.type='button';button.title='在 Eagle 中评为 '+i+' 星';button.setAttribute('aria-label',button.title);
    button.append(icon('star'));button.addEventListener('click',safe(()=>rate(i)));
    button.addEventListener('pointerenter',()=>{for(const [k,b] of [...el('stars').children].entries())b.classList.toggle('filled',k<i);});
    el('stars').append(button);
  }
  el('stars').addEventListener('pointerleave',()=>rateUI(metadata?.star||0));
  on('unrate',()=>rate(0));
  on('rate',async()=>{
    if(!el('ratingPop').hidden){show('ratingPop',false);return;}
    const epoch=version;
    if(!metadata)await readMeta();
    if(epoch!==version||!metadata)return;
    const box=el('rate').getBoundingClientRect();
    el('ratingPop').style.top=(box.bottom+6)+'px';
    el('ratingPop').style.right=Math.max(10,window.innerWidth-box.right-62)+'px';
    rateUI(metadata.star);show('ratingPop',true);
    el('stars').children[Math.max(0,metadata.star-1)]?.focus({preventScroll:true});
  });
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#ratingPop,#rate'))show('ratingPop',false);});
  function metaPanel(){
    const node=el('metadata');node.replaceChildren();
    if(!active)return;
    const info=active.doc;
    const badges=make('div','metadataRow');
    function addFilter(name,kind,value){
      const b=make('button','tag',name);b.type='button';
      b.title='按'+({site:'来源',tag:'标签',color:'颜色',format:'文件格式',folder:'文件夹'}[kind])+'筛选';
      b.addEventListener('click',safe(()=>watch.filter(kind,value)));
      badges.append(b);return b;
    }
    const fields=window.refinement.describe(active.row.id);
    if(fields.format)addFilter(fields.format.toUpperCase(),'format',fields.format);
    for(const folder of fields.folders){
      const button=addFilter(folder.name,'folder',folder.id);
      button.classList.add('metaFolder');button.title='查看 '+folder.path+' 中的素材';
      button.prepend(icon('folder'));
    }
    if(info.site)addFilter(info.site.replace(/^www\./,''),'site',info.site);
    for(const t of metadata?.tags??info.labels??[])addFilter(t,'tag',t);
    for(const c of info.palette??[]){
      const chip=addFilter('','color',c);
      chip.classList.add('colorDot');chip.style.background='rgb('+c.join(',')+')';chip.title='按这个主色筛选';
    }
    if(metadata?.added){
      const d=new Date(metadata.added);
      if(Number.isFinite(d.getTime()))badges.prepend(make('span','',d.toLocaleDateString('zh-CN')+' 添加'));
    }
    if(badges.children.length)node.append(badges);
    if(metadata?.annotation)node.append(make('p','',metadata.annotation));
    if(active.row.video)for(const mark of metadata?.markers??info.markers??[]){
      const line=make('button','timeNote',clock(mark.time,2)+'  '+mark.text);
      line.addEventListener('click',()=>window.playerDesk.jump(mark.time));
      node.append(line);
    }
    if(!node.children.length)node.append(make('p','','当前素材没有标签或备注。'));
  }
  async function readMeta(){
    const current=active,token=version;
    if(!current)return;
    const item=await lens.details(current.row.id);
    if(token!==version)return;
    metadata=item;ratings[item.id]=item.star;
    refinement.mark(item.id,item.star);
    rateUI(item.star);
    show('annotate',!!item.canComment&&current.row.video);
    if(current.row.video)window.playerDesk.markers(item.markers||[]);
    if(!el('metadata').hidden)metaPanel();
  }
  function loaded(row,doc){
    ++version;active={row,doc};metadata=null;
    rateUI(ratings[row.id]??row.star??0);paint();
    show('removeClip',!!row.clipID);show('annotate',false);
    readMeta().catch(()=>{});
  }
  function clear(){
    ++version;active=null;metadata=null;show('ratingPop',false);show('metadata',false);show('annotate',false);
    el('metadata').replaceChildren();
  }
  on('sourceFields',async()=>{
    if(!el('metadata').hidden){show('metadata',false);window.jj.label('sourceFields','查看 Eagle 信息');return;}
    metaPanel();show('metadata',true);window.jj.label('sourceFields','收起 Eagle 信息');
    if(!metadata)await readMeta();
  });
  let edit=null;
  function editor(annotation){
    if(!active||el('edit').open)return;
    const player=window.playerDesk;player.pause();
    const item=gallery.selectedItem;
    edit={id:active.row.id,time:player.time,clipID:item?.clipID,annotation};
    el('editTitle').textContent=annotation?'在 Eagle 标注当前帧':'编辑导出说明';
    el('editHint').textContent=annotation?'保存后，标注会写入 Eagle 原视频的 '+clock(edit.time,2)+' 处。':'说明将出现在拼图和导出的出处文件中。';
    el('saveEdit').textContent=annotation?'保存到 Eagle':'确定';
    show('editError',false);
    const field=el('editNote');field.value=annotation?'':item?.note||'';
    el('edit').showModal();field.focus();
  }
  on('writeNote',()=>editor(false));on('annotate',()=>editor(true));
  on('cancelEdit',()=>el('edit').close());
  on('editForm',async e=>{
    e.preventDefault();
    if(!edit||el('saveEdit').disabled)return;
    el('saveEdit').disabled=true;
    const target=edit,value=el('editNote').value.trim();
    try{
      if(target.annotation){
        if(!value)throw new Error('请填写标注内容。');
        await lens.comment(target.id,target.time,value);
        (notes[target.id]??=[]).unshift({duration:target.time,annotation:value});
        refinement.commented(target.id,target.time);
        el('edit').close();
        toast('标注已保存到 Eagle');
        if(active?.row.id===target.id){show('metadata',true);window.jj.label('sourceFields','收起 Eagle 信息');await readMeta().catch(()=>{});}
      }else{
        const entry=entries.find(v=>v.clipID===target.clipID);
        if(entry){entry.note=value;el('edit').close();changed(entry);}
      }
    }catch(err){el('editError').textContent=err.message;show('editError',true);}
    finally{el('saveEdit').disabled=false;}
  },'submit');
  window.picks={
    bind(api){watch=api;},get ratings(){return ratings;},get notes(){return notes;},readMeta,loaded,clear,paint,gesture,add,
    restore(items){
      for(const item of items)if(!entries.some(v=>id(v)===id(item)))insert(item,true);
      paint();
    },
    reset(){entries=[];anchor=-1;for(const m of [ratings,notes])for(const k of Object.keys(m))delete m[k];clear();paint();},
    get count(){return entries.length;},anchor(i){anchor=i;},
    results:()=>({items:entries.map(i=>({...i})),total:entries.length,version:'local'})
  };
})();
