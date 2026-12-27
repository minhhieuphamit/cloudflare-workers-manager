import {cf,cfRaw,workerPath} from './cf';
import {hash,b64} from './security';
export async function source(id:string,name:string,token:string){
 const r=await cfRaw(workerPath(id,name)+'/content/v2',token);
 const type=r.headers.get('content-type')||'';
 if(type.includes('multipart/form-data')){
  const f=await r.formData();const items=[...f.entries()].filter(([k])=>k!=='metadata');
  if(items.length!==1||typeof items[0][1]==='string')throw Error('Chỉ hỗ trợ Worker JavaScript một module; dùng Wrangler cho project nhiều file.');
  const [part,file]=items[0] as [string,File];if(!/\.(m?js)$/.test(part)||file.size>512000)throw Error('Module không hỗ trợ hoặc quá 500 KB');
  const code=await file.text();return {code,part,module:true,revision:b64(await hash(code))};
 }
 if(!/javascript|ecmascript|text\/plain/.test(type))throw Error('Định dạng script không hỗ trợ');
 const code=await r.text();if(code.length>512000)throw Error('Script quá lớn');return {code,part:'worker.js',module:false,revision:b64(await hash(code))};
}
export async function deploy(id:string,name:string,token:string,code:string,revision:string){
 const current=await source(id,name,token);if(current.revision!==revision)throw Error('Code đã thay đổi từ lần mở. Hãy tải lại trước khi deploy.');
 const f=new FormData();f.append('metadata',new Blob([JSON.stringify(current.module?{main_module:current.part}:{body_part:current.part})],{type:'application/json'}),'metadata.json');
 f.append(current.part,new Blob([code],{type:current.module?'application/javascript+module':'application/javascript'}),current.part);
 return cf(workerPath(id,name)+'/content',token,{method:'PUT',body:f});
}
