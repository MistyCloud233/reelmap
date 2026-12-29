'use strict';

// Owns the Eagle SDK lifecycle. The built-in search engine runs offline.
// No HTTP server, injected script, shell evaluation or remote content.
(() => {
  const {spawn} = require('child_process');
  const path = require('path');
  const {createHash} = require('crypto');
  const {existsSync} = require('fs');
  const {createInterface} = require('readline');
  let binary='';
  const waiting = new Map();
  let child, portable, serial = 0, root = '', base = '', starting = false;
  let handlers = {}, visible = false, session = 0, exiting = false;
  const onError = message => handlers.error?.(message);
  function stop(message = '检索已关闭') {
    ++session;
    if(portable){portable.stop();portable=null;}
    const old = child;
    child = null;
    for (const entry of waiting.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(message));
    }
    waiting.clear();
    if (old && old.exitCode === null) {
      try {old.stdin.end('{"op":"exit","seq":0}\n');} catch {}
      const kill = setTimeout(() => {if (old.exitCode === null) old.kill('SIGTERM');},2500);
      old.once('exit', () => clearTimeout(kill));
    }
  }
  function launch() {
    if (child) return;
    if (!existsSync(binary)) throw new Error('请重新打开插件。');
    const worker = spawn(binary, ['--eagle'], {shell:false, stdio:['pipe','pipe','pipe']});
    child = worker;
    worker.stderr.resume();
    const failure = () => {
      if (child !== worker) return;
      const message = '本机检索进程已退出。请点「重新连接」。';
      if(starting){
        child=null;
        for(const task of waiting.values()){clearTimeout(task.timer);task.reject(new Error(message));}
        waiting.clear();return;
      }
      stop(message);
      if (visible) onError(message);
    };
    worker.on('error', failure);
    worker.stdin.on('error', failure);
    worker.once('exit', failure);
    createInterface({input:worker.stdout,crlfDelay:Infinity}).on('line', line => {
      if (child !== worker) return;
      let msg;
      try { msg = JSON.parse(line); } catch {return;}
      if (msg.event) { handlers.event?.(msg); return; }
      const task = waiting.get(msg.seq);
      if (!task) return;
      clearTimeout(task.timer);
      waiting.delete(msg.seq);
      if (msg.error) task.reject(new Error(msg.error));
      else task.resolve(msg);
    });
  }
  async function rpc(op, fields = {}) {
    if(portable){
      if(root!==eagle.library.path)throw new Error('资源库已经切换，请重新连接。');
      return portable.rpc(op,fields);
    }
    if (!child) throw new Error('当前连接已关闭，请重新连接。');
    const seq = ++serial;
    const message = JSON.stringify({...fields,op,seq}) + '\n';
    if (Buffer.byteLength(message) > 23999000) throw new Error('参考图较大，请先缩小再试。');
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => {
        waiting.delete(seq);
        reject(new Error('处理时间较长，请重试。'));
      },op==='export'||op==='contact'?600000:op === 'begin' ? 90000:60000);
      waiting.set(seq,{resolve,reject,timer});
      child.stdin.write(message);
    });
  }
  const selected = async () => {
    const items = await eagle.item.getSelected();
    return items.filter(x => x && x.id).map(x => ({id:x.id,name:x.name,ext:x.ext}));
  };
  async function selection() {
    const [items, folders] = await Promise.all([
      selected().catch(()=>[]),
      eagle.folder.getSelected().catch(()=>[])
    ]);
    return {items,folders:folders.filter(f=>f && f.id).map(f=>({id:f.id,name:f.name}))};
  }
  async function scope(id) {
    if (id === 'all') return undefined;
    if (id === 'selection') return (await selected()).map(x=>x.id);
    if (id !== 'folder') return [];
    const folders = (await eagle.folder.getSelected()).map(f=>f.id);
    if (!folders.length) return [];
    const items = await eagle.item.get({folders,fields:['id']});
    return items.map(x=>x.id);
  }
  async function connect() {
    if(exiting) return;
    const previous=root;
    stop();
    let turn = session;
    visible = true;
    handlers.connecting?.(!!previous && previous===eagle.library.path);
    try {
      root = eagle.library.path;
      if (!root) throw new Error('请先在 Eagle 中打开一个资源库。');
      let catalog;
      const contextTask=selection();
      const folder=base||path.dirname(require('url').fileURLToPath(window.location.href));
      binary=path.join(folder,'engine','apple','ReelmapEngine');
      if(process.platform==='darwin'&&process.arch==='arm64'&&existsSync(binary)){
        starting=true;
        try{launch();catalog=await rpc('begin',{root});}
        catch{
          if(turn!==session)return;
          stop();turn=session;
        }finally{starting=false;}
      }
      if(turn!==session)return;
      if(!catalog){
        const {Service}=require(path.join(folder,'engine','service.cjs'));
        portable=new Service({root,view:window,eagle,emit:msg=>{if(turn===session)handlers.event?.(msg);}});
        catalog=await rpc('begin',{root});
      }
      const context=await contextTask;
      if (turn !== session) return;
      const historyKey=createHash('sha256').update(path.resolve(root)).digest('hex').slice(0,32);
      handlers.ready?.({...catalog,historyKey}, context);
    } catch (failure) {
      if (turn === session) onError(failure.message);
    }
  }
  async function reveal(id) {
    if (!id || root !== eagle.library.path) throw new Error('资源库已经切换，请重新搜索。');
    if (typeof eagle.item.open === 'function') await eagle.item.open(id);
    else {
      const item = await eagle.item.getById(id);
      if (!item) throw new Error('当前库里找不到这份素材。');
      await item.open();
    }
  }
  function attach(callbacks) {
    handlers = callbacks;
    const resume=()=>{
      if (exiting) return;
      if (!visible || root!==eagle.library.path) connect();
      else if(child||portable) handlers.focus?.();
    };
    const hide=()=>{
      if(!visible) return;
      visible=false;
      handlers.suspended?.();
      stop();
    };
    const end=()=>{exiting=true;hide();};
    eagle.onPluginCreate(plugin => {base=plugin?.path||base;if (!visible) connect();});
    eagle.onPluginRun?.(() => { if (!visible) connect(); });
    eagle.onPluginShow(resume);
    eagle.onLibraryChanged?.(() => {
      if (visible) connect();
      else stop();
    });
    eagle.onPluginHide(hide);
    eagle.onPluginBeforeExit(end);
    window.addEventListener('beforeunload',end);
    // On macOS the webview can survive sleep, minimization or a Space switch
    // without the SDK issuing a matching Show event.
    window.addEventListener('focus',resume);
    window.addEventListener('pageshow',()=>{if(!visible&&root) resume();});
    window.addEventListener('pointerdown',()=>{if(!visible&&root) resume();},true);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden && !visible && root) resume();});
  }
  async function putText(text) {
    if (!text) return;
    if (typeof eagle.clipboard?.writeText === 'function') await eagle.clipboard.writeText(text);
    else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else throw new Error('剪贴板暂时不可用');
  }
  // Metadata edits only follow explicit rating or timestamp actions.
  async function realItem(id) {
    if(!id||!visible||root!==eagle.library.path)throw new Error('资源库已切换，请重新搜索。');
    const item=await eagle.item.getById(id);
    if(!item||item.id!==id||root!==eagle.library.path||item.isDeleted)throw new Error('找不到这份素材，请更新索引。');
    return item;
  }
  async function copyOriginal(id,file){
    const current=root;
    const item=await realItem(id);
    const original=String(item.filePath||'');
    if(!path.isAbsolute(original)||!existsSync(original)||current!==root||root!==eagle.library.path)
      throw new Error('找不到原文件，请在 Eagle 中检查。');
    if(!file)return putText(original);
    if(typeof eagle.clipboard.copyFiles!=='function')throw new Error('当前版本的 Eagle 不支持复制文件，请升级后再试。');
    await eagle.clipboard.copyFiles([original]);
  }
  async function details(id){
    const item=await realItem(id);
    const comments=Array.isArray(item.comments)?item.comments:[];
    return {id,star:Number(item.star)||0,annotation:String(item.annotation||'').slice(0,12000),
      url:String(item.url||''),tags:Array.from(item.tags||[]),folders:Array.from(item.folders||[]),
      added:item.importedAt,modified:item.modifiedAt,canComment:typeof item.addComment==='function',
      markers:comments.filter(c=>Number.isFinite(c.duration)&&c.duration>=0).map(c=>({time:c.duration,text:String(c.annotation||'')}))};
  }
  async function rate(id,value,was){
    if(!Number.isInteger(value)||value<0||value>5)throw new Error('评分应在 0 到 5 之间。');
    const item=await realItem(id);
    const old=Number(item.star)||0;
    if(old===value)return old;
    if(old!==was)throw new Error('Eagle 的评分已更新，请重新选择星级。');
    item.star=value;
    await item.save();
    const stored=Number((await realItem(id)).star)||0;
    if(stored!==value)throw new Error('没有确认到新评分，请在 Eagle 中检查。');
    return stored;
  }
  async function comment(id,time,text){
    const item=await realItem(id);
    if(typeof item.addComment!=='function')throw new Error('当前版本的 Eagle 暂不支持写入视频标注。');
    if(!Number.isFinite(time)||time<0||!text?.trim())throw new Error('请提供标注内容。');
    await item.addComment({duration:time,annotation:String(text).trim().slice(0,12000)});
  }
  async function exportItems(chosen){
    if(!chosen.length)throw new Error('请先选择画面。');
    const before=root;
    const selection=await eagle.dialog.showOpenDialog({title:'选择导出位置',properties:['openDirectory','createDirectory']});
    const directory=selection?.filePaths?.[0];
    if(!directory||selection.canceled)return null;
    if(before!==root||root!==eagle.library.path)throw new Error('资源库已切换，请重新选择。');
    return rpc('export',{chosen,directory});
  }
  async function floatWindow(){
    const flag=!await eagle.window.isAlwaysOnTop();
    await eagle.window.setAlwaysOnTop(flag);
    return flag;
  }
  async function source(url){
    if(url==='https://github.com/MistyCloud233')return eagle.shell.openExternal(url);
    const host=new URL(url);
    if(host.protocol!=='https:'||!['www.metmuseum.org','www.vam.ac.uk','www.moma.org','www.mplus.org.hk','www.shanghaimuseum.net','designmuseum.org','access.posterhouse.org','posterhouse.org','www.cooperhewitt.org','www.bauhauskooperation.com','www.bauhaus.de','www.aboutswitzerland.eda.admin.ch','www.architecture.com','www.tate.org.uk','letterformarchive.org','www.designmuseum.org','www.getty.edu','collections.vam.ac.uk'].includes(host.hostname))throw new Error('参考来源不可用。');
    return eagle.shell.openExternal(host.href);
  }
  window.lens = Object.freeze({attach,connect,rpc,selection,scope,reveal,copyOriginal,putText,details,rate,comment,exportItems,floatWindow,source});
})();
