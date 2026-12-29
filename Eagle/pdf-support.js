'use strict';
// Load the document renderer lazily. Files are supplied as bytes, and the
// optional support data can only come from the local, fixed resource set.
(() => {
  let pdf;
  window.reelmapPDF=async(bytes,read)=>{
    await import('./engine/pdf-compat.js');
    pdf??=import('./runtime/pdf.min.mjs');
    const api=await pdf;
    api.GlobalWorkerOptions.workerSrc=new URL('./engine/pdf-worker.mjs',window.location.href).href;
    class BinaryData {
      async fetch({filename}){
        const safe=String(filename||'');
        if(!/^[a-zA-Z0-9_+.-]{1,100}$/.test(safe)||safe.includes('..'))throw new Error('无效的字体文件名。');
        const file=/\.(ttf|otf|pfb)$/i.test(safe)?'fonts/'+safe:'cmaps/'+safe.replace(/\.bcmap$/,'')+'.bcmap';
        return Uint8Array.from(await read(file));
      }
    }
    const task=api.getDocument({data:Uint8Array.from(bytes),useWorkerFetch:false,enableXfa:false,useWasm:false,
      isEvalSupported:false,disableWorkerRendering:true,disableAutoFetch:true,BinaryDataFactory:BinaryData,
      useSystemFonts:true,stopAtErrors:false,verbosity:0,maxImageSize:64000000});
    let timer;
    const stop=new Promise((_,reject)=>{
      const halt=()=>{
        reject(new Error('这份 PDF 已加密或暂时无法读取。'));
        task.destroy().catch(()=>{});
      };
      timer=setTimeout(halt,20000);task.onPassword=halt;
    });
    try{
      const doc=await Promise.race([task.promise,stop]);
      const permissions=await Promise.race([doc.getPermissions(),stop]);
      if(permissions&&!permissions.includes(api.PermissionFlag.COPY)){
        await doc.destroy();
        throw new Error('这份 PDF 限制了内容复制。');
      }
      return doc;
    }
    finally{clearTimeout(timer);}
  };
})();
