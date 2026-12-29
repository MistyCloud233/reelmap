'use strict';
// Isolated Eagle façade. The fixture directory belongs to the test process.
const fs=require('node:fs');
const path=require('node:path');
const {nativeImage}=require('electron');
const dir=process.argv.find(arg=>arg.startsWith('--sandbox-data=')).slice(15);
const root=path.join(dir,'Gallery.library');
const hooks={},items=new Map(),record={text:'',image:0,writes:0,pinned:false,links:[]};
const events=['PluginCreate','PluginRun','PluginShow','PluginHide','LibraryChanged','PluginBeforeExit'];
window.nativeImage=nativeImage;
window.eagle={
  ...Object.fromEntries(events.map(key=>['on'+key,handler=>{hooks[key]=handler;}])),
  library:{path:root},
  shell:{openExternal:async url=>{record.links.push(url);}},
  folder:{getSelected:async()=>[]},
  clipboard:{writeText:t=>{record.text=t;},copyFiles:paths=>{record.files=paths;},writeImage:img=>{record.image=img.getSize().width;}},
  dialog:{showOpenDialog:async()=>({filePaths:[path.join(dir,'exports')]})},
  window:{isAlwaysOnTop:async()=>record.pinned,setAlwaysOnTop:async yes=>{record.pinned=yes;}},
  item:{
    getSelected:async()=>[],get:async()=>[],open:id=>{record.opened=id;},
    getById:async id=>{
      if(!/^[-_a-zA-Z0-9]+$/.test(id))throw new Error('Invalid ID');
      const meta=path.join(root,'images',id+'.info','metadata.json');
      if(!items.has(id))items.set(id,JSON.parse(fs.readFileSync(meta,'utf8')));
      const raw=items.get(id);
      return {...raw,filePath:path.join(root,'images',id+'.info',raw.name+'.'+raw.ext),importedAt:raw.modificationTime,async save(){raw.star=this.star;record.writes++;},
        async addComment(data){raw.comments??=[];raw.comments.push(data);record.writes++;}};
    }
  }
};
window.qa={hooks,record,items};
