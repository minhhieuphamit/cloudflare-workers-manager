export const API='https://api.cloudflare.com/client/v4';
export class ApiError extends Error { status:number; constructor(status:number,message:string){super(message);this.status=status} }
export async function cfRaw(path:string,token:string,init:RequestInit={}) {
 const h=new Headers(init.headers); h.set('Authorization','Bearer '+token);
 const r=await fetch(API+path,{...init,headers:h,redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok) {let message='Cloudflare HTTP '+r.status;try{const j:any=await r.json();message+=': '+(j.errors?.map((x:any)=>x.message).join('; ')||'API error');}catch{} throw new ApiError(r.status,message.slice(0,350));}return r;
}
export async function cf<T=any>(path:string,token:string,init:RequestInit={}) {const r=await cfRaw(path,token,init);const data:any=await r.json();if(data.success===false)throw new ApiError(400,'Cloudflare từ chối yêu cầu');return data.result as T;}
export function accountPath(id:string){return '/accounts/'+id;}
export function workerPath(id:string,name:string){return accountPath(id)+'/workers/scripts/'+encodeURIComponent(name);}
export function utcDay(){return new Date().toISOString().slice(0,10);}
export async function metrics(id:string,token:string){
 const query='query Metrics($id: string, $start: string, $end: string) { viewer { accounts(filter:{accountTag:$id}) { workersInvocationsAdaptive(limit:1000, filter:{datetime_geq:$start,datetime_leq:$end}) { dimensions { scriptName } sum { requests errors } } } } }';
 const r=await cfRaw('/graphql',token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables:{id,start:utcDay()+'T00:00:00Z',end:new Date().toISOString()}})});
 const j:any=await r.json();if(j.errors?.length)throw Error('Analytics: '+String(j.errors[0].message).slice(0,250));
 const a=j.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive;
 if(!Array.isArray(a)||a.length>=1000)throw Error('Analytics không đầy đủ hoặc vượt giới hạn truy vấn');
 return a as {dimensions:{scriptName:string},sum:{requests:number,errors:number}}[];
}
export async function logs(id:string,name:string,token:string) {
 return cf(accountPath(id)+'/workers/observability/telemetry/query',token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({queryId:'manager-'+name,timeframe:{from:Date.now()-3600000,to:Date.now()},view:'events',limit:100,dry:true,parameters:{filters:[{key:'$metadata.service',operation:'eq',type:'string',value:name}]}})});
}
export function validateEndpoint(input:string) {
 const u=new URL(input);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!u.hostname.endsWith('.workers.dev')||u.hostname.split('.').length<4)throw Error('Health check chỉ hỗ trợ HTTPS *.workers.dev (không redirect)');return u.toString();
}
export async function hourly(id:string,token:string){
 const end=new Date(), start=Math.floor(end.getTime()/3600000)*3600000-23*3600000;
 const query='query Hourly($id: string, $start: string, $end: string) { viewer { accounts(filter:{accountTag:$id}) { workersInvocationsAdaptive(limit:10000, filter:{datetime_geq:$start,datetime_leq:$end}) { dimensions { scriptName datetimeHour } sum { requests errors } } } } }';
 const r=await cfRaw('/graphql',token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables:{id,start:new Date(start).toISOString(),end:end.toISOString()}})});
 const j:any=await r.json();
 if(j.errors?.length)throw Error('Analytics: '+String(j.errors[0].message).slice(0,250));
 const rows=j.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive;
 if(!Array.isArray(rows)||rows.length>=10000)throw Error('Không lấy được đầy đủ số liệu theo giờ');
 return {start,end:end.getTime(),rows:rows.map(({dimensions:d,sum:s})=>({name:d.scriptName,hour:Date.parse(d.datetimeHour),requests:s.requests,errors:s.errors}))};
}
