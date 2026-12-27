import {bot,schedule} from './settings';
import {cf,accountPath,metrics,utcDay,validateEndpoint} from './cf';
import {withLock,AccountBusy} from './lock';
import {open} from './security';
export interface Env { LIVE:DurableObjectNamespace; DB:D1Database; ASSETS:Fetcher; ADMIN_PASSWORD:string; ENCRYPTION_KEY:string; SESSION_SECRET:string; TELEGRAM_BOT_TOKEN?:string; TELEGRAM_CHAT_ID?:string; ACCOUNT_BATCH?:string; HEALTH_BATCH?:string }
export type Account={id:string;name:string;token:string;deploy_token:string|null;quota:number;metrics_day:string|null;alerted_level:number;enabled:number};
export type Worker={account_id:string;name:string;endpoint:string|null;failures:number;alerted:number;status:string};
export const now=()=>Math.floor(Date.now()/1000);
export const err=(e:unknown)=>e instanceof Error?e.message.slice(0,350):'Lỗi không xác định';
export async function event(env:Env,level:string,message:string,account?:string,worker?:string){await env.DB.prepare('INSERT INTO events(level,message,account_id,worker) VALUES(?,?,?,?)').bind(level,message.slice(0,350),account??null,worker??null).run();}
export async function telegram(env:Env,message:string) {
 const {token,chat,enabled}=await bot(env); if(!enabled||!token||!chat)return false;
 const r=await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text:message.slice(0,3500)}),redirect:'error',signal:AbortSignal.timeout(8000)}).catch(()=>{throw Error('Không thể kết nối Telegram')});
 if(!r.ok)throw Error('Telegram HTTP '+r.status);
 return true;
}
async function alert(env:Env,message:string,account:string,worker?:string){try{await telegram(env,message);return true;}catch{await event(env,'warn','Gửi Telegram thất bại',account,worker);return false;}}
export async function account(env:Env,id:string){const a=await env.DB.prepare('SELECT * FROM accounts WHERE id=?').bind(id).first<Account>();if(!a)throw Error('Không tìm thấy tài khoản');return a;}
export async function worker(env:Env,id:string,name:string){const w=await env.DB.prepare('SELECT * FROM workers WHERE account_id=? AND name=?').bind(id,name).first<Worker>();if(!w)throw Error('Không tìm thấy Worker');return w;}
export const readToken=(env:Env,a:Account)=>open(a.token,env.ENCRYPTION_KEY,a.id+':read');
export async function sync(env:Env,a:Account){
 await env.DB.prepare('UPDATE accounts SET attempted_at=? WHERE id=?').bind(now(),a.id).run();
 let token:string;
 try{
 token=await readToken(env,a);
 const scripts=await cf<any[]>(accountPath(a.id)+'/workers/scripts',token);
 if(!Array.isArray(scripts)||scripts.length>500)throw Error('Danh sách Worker vượt giới hạn 500 hoặc phản hồi không hợp lệ');
 const names=scripts.map(s=>String(s.id||'')).filter(n=>/^[a-zA-Z0-9_-]{1,128}$/.test(n));
 if(names.length!==scripts.length)throw Error('Tên Worker không hợp lệ');
 // Preserve health settings. No destructive remote operation.
 const statements=scripts.map(s=>env.DB.prepare('INSERT INTO workers(account_id,name,modified) VALUES(?,?,?) ON CONFLICT(account_id,name) DO UPDATE SET modified=excluded.modified').bind(a.id,s.id,s.modified_on??null));
 const existing=await env.DB.prepare('SELECT name FROM workers WHERE account_id=?').bind(a.id).all<{name:string}>();
 const current=new Set(names);
 for(const w of existing.results)if(!current.has(w.name))statements.push(env.DB.prepare('DELETE FROM workers WHERE account_id=? AND name=?').bind(a.id,w.name));
 // Fixed-size batches keep D1 bound variable and request sizes small.
 for(let i=0;i<statements.length;i+=50)await env.DB.batch(statements.slice(i,i+50));
 await env.DB.prepare('UPDATE accounts SET synced_at=?,error=NULL WHERE id=?').bind(now(),a.id).run();
 }catch(e){await env.DB.prepare('UPDATE accounts SET error=? WHERE id=?').bind(err(e),a.id).run();await event(env,'error','Đồng bộ: '+err(e),a.id);return;}
 try{
 const rows=await metrics(a.id,token);const day=utcDay();let requests=0,errors=0;
 const updates=rows.map(r=>{requests+=Number(r.sum.requests)||0;errors+=Number(r.sum.errors)||0;return env.DB.prepare('UPDATE workers SET requests=?,errors=?,metrics_day=? WHERE account_id=? AND name=?').bind(r.sum.requests,r.sum.errors,day,a.id,r.dimensions.scriptName);});
 const allUpdates=[env.DB.prepare('UPDATE workers SET requests=0,errors=0,metrics_day=? WHERE account_id=?').bind(day,a.id),...updates];
 for(let i=0;i<allUpdates.length;i+=50)await env.DB.batch(allUpdates.slice(i,i+50));
 const old=a.metrics_day===day?a.alerted_level:0;const level=requests>=a.quota*.95?95:requests>=a.quota*.8?80:0;
 let sent=old;if(level>old){await event(env,'warn','Đạt '+level+'% ngưỡng request/ngày',a.id);if(await alert(env,'⚠️ '+a.name+': '+requests+' / '+a.quota+' requests hôm nay (UTC)',a.id))sent=level;}
 await env.DB.prepare('UPDATE accounts SET requests=?,errors=?,metrics_day=?,alerted_level=?,analytics_error=NULL WHERE id=?').bind(requests,errors,day,sent,a.id).run();
 }catch(e){await env.DB.prepare('UPDATE accounts SET analytics_error=? WHERE id=?').bind(err(e),a.id).run();}
}
export async function health(env:Env,w:Worker){
 if(!w.endpoint)throw Error('Chưa cấu hình URL health check');
 let state='down',latency:number|null=null,http:number|null=null;const start=Date.now();
 try{const url=validateEndpoint(w.endpoint);const r=await fetch(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(6000),headers:{'User-Agent':'WorkersManager-Health/1.0'}});latency=Date.now()-start;http=r.status;state=r.ok?'up':'down';await r.body?.cancel();}catch{}
 const failures=state==='up'?0:w.failures+1;let alerted=w.alerted;
 if(failures>=3&&!alerted){await event(env,'error','Health check thất bại 3 lần liên tiếp',w.account_id,w.name);if(await alert(env,'🔴 Worker '+w.name+' không phản hồi thành công',w.account_id,w.name))alerted=1;}
 if(state==='up'&&w.alerted){await event(env,'info','Worker phục hồi',w.account_id,w.name);await alert(env,'🟢 Worker '+w.name+' đã phục hồi',w.account_id,w.name);alerted=0;}
 if(state!==w.status)await event(env,state==='up'?'info':'warn','Health: '+state+(http?' (HTTP '+http+')':''),w.account_id,w.name);
 await env.DB.prepare('UPDATE workers SET status=?,latency=?,http_status=?,checked_at=?,failures=?,alerted=? WHERE account_id=? AND name=?').bind(state,latency,http,now(),failures,alerted,w.account_id,w.name).run();
 return {status:state,latency,http};
}
// Skip only the busy account after a short retry. It stays due for the next tick.
async function scheduledTask(env:Env,id:string,task:()=>Promise<void>){
 try{await withLock(env,id,task,1)}
 catch(e){if(!(e instanceof AccountBusy))throw e}
}
export async function tick(env:Env){
 const {syncMinutes,healthMinutes,accounts:limit,checks}=await schedule(env);
 const syncBefore=now()-60*syncMinutes, checkBefore=now()-60*healthMinutes;
 const accounts=await env.DB.prepare('SELECT id FROM accounts WHERE enabled=1 AND attempted_at<=? ORDER BY attempted_at LIMIT ?').bind(syncBefore,limit).all<Account>();
 for(const {id} of accounts.results)await scheduledTask(env,id,async()=>{
  const a=await env.DB.prepare('SELECT * FROM accounts WHERE id=? AND enabled=1 AND attempted_at<=?').bind(id,syncBefore).first<Account>();
  if(a)await sync(env,a);
 });
 const workers=await env.DB.prepare('SELECT w.account_id,w.name FROM workers w JOIN accounts a ON a.id=w.account_id WHERE a.enabled=1 AND w.endpoint IS NOT NULL AND COALESCE(w.checked_at,0)<=? ORDER BY COALESCE(w.checked_at,0) LIMIT ?').bind(checkBefore,checks).all<Worker>();
 // Limit fan-out, including Telegram calls, per cron invocation.
 for(const {account_id:id,name} of workers.results)await scheduledTask(env,id,async()=>{
  const w=await env.DB.prepare('SELECT w.* FROM workers w JOIN accounts a ON a.id=w.account_id WHERE w.account_id=? AND w.name=? AND a.enabled=1 AND w.endpoint IS NOT NULL AND COALESCE(w.checked_at,0)<=?').bind(id,name,checkBefore).first<Worker>();
  if(w)await health(env,w);
 });
 await env.DB.prepare('DELETE FROM events WHERE ts<?').bind(now()-14*86400).run();
 await env.DB.prepare('DELETE FROM login_limits WHERE expires<?').bind(now()).run();
}
