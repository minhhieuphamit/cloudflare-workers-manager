import {configure,receive} from './commands';
import {findChats,settings,saveBot,saveSchedule} from './settings';
import {Hono} from 'hono';
import {bodyLimit} from 'hono/body-limit';
import {getCookie,setCookie,deleteCookie} from 'hono/cookie';
import {seal,equal,session,validSession,open,hash,b64} from './security';
import {hourly,cf,accountPath,logs,validateEndpoint,utcDay} from './cf';
import {type Env,account,worker,readToken,sync,health,tick,telegram,event,err,now} from './monitor';
import {withLock,AccountBusy} from './lock';
import {source,deploy} from './editor';
const app=new Hono<{Bindings:Env}>();
const cookie='wm_session';
const fail=(c:any,message:string,status=400)=>c.json({error:message},status);
const secure=(url:string)=>new URL(url).protocol==='https:';
app.post('/telegram/updates',bodyLimit({maxSize:500000}),c=>receive(c.env,c.req.raw));
app.use('/api/*',bodyLimit({maxSize:750000}));
app.use('/api/*',async(c,next)=>{
 c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');c.header('X-Frame-Options','DENY');
 if(!['GET','HEAD'].includes(c.req.method)){
  if(c.req.header('Origin')!==new URL(c.req.url).origin)return fail(c,'Origin không hợp lệ',403);
  if(!c.req.header('Content-Type')?.startsWith('application/json'))return fail(c,'Yêu cầu JSON',415);
 }
 const len=Number(c.req.header('Content-Length')||0);if(len>750000)return fail(c,'Dữ liệu quá lớn',413);
 if(c.req.path==='/api/login')return next();
 if(!await validSession(getCookie(c,cookie),c.env.SESSION_SECRET))return fail(c,'Vui lòng đăng nhập',401);
 await next();
});
app.onError((e,c)=>fail(c,err(e),e instanceof AccountBusy?409:400));
app.post('/api/login',async c=>{
 const env=c.env;if(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<16||!env.SESSION_SECRET||env.SESSION_SECRET.length<32)return fail(c,'Chưa cấu hình Secrets hợp lệ',503);
 const ip=b64(await hash(c.req.header('CF-Connecting-IP')||'local'));
 const t=now();
 const row=await env.DB.prepare('INSERT INTO login_limits(ip,attempts,expires) VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET attempts=CASE WHEN expires<? THEN 1 ELSE attempts+1 END, expires=CASE WHEN expires<? THEN ? ELSE expires END RETURNING attempts').bind(ip,t+900,t,t,t+900).first<{attempts:number}>();
 if((row?.attempts||0)>8)return fail(c,'Quá nhiều lần thử. Đợi 15 phút.',429);
 const b=await c.req.json();if(typeof b.password!=='string'||b.password.length>1024||!await equal(b.password,env.ADMIN_PASSWORD))return fail(c,'Mật khẩu không đúng',401);
 await env.DB.prepare('DELETE FROM login_limits WHERE ip=?').bind(ip).run();
 setCookie(c,cookie,await session(env.SESSION_SECRET),{httpOnly:true,secure:secure(c.req.url),sameSite:'Strict',path:'/',maxAge:28800});return c.json({ok:true});
});
app.post('/api/logout',c=>{deleteCookie(c,cookie,{path:'/',secure:secure(c.req.url),sameSite:'Strict'});return c.json({ok:true});});
app.get('/api/session',c=>c.json({ok:true}));
app.get('/api/dashboard',async c=>{
 const [accounts,workers,events]=await Promise.all([
 c.env.DB.prepare('SELECT id,name,quota,enabled,synced_at,error,analytics_error,requests,errors,metrics_day,deploy_token IS NOT NULL AS can_deploy FROM accounts ORDER BY name').all(),
 c.env.DB.prepare('SELECT w.*,a.name AS account_name FROM workers w JOIN accounts a ON a.id=w.account_id ORDER BY a.name,w.name').all(),
 c.env.DB.prepare('SELECT e.*,a.name AS account_name FROM events e LEFT JOIN accounts a ON e.account_id=a.id ORDER BY e.id DESC LIMIT 200').all()]);
 return c.json({accounts:accounts.results,workers:workers.results,events:events.results,day:utcDay(),settings:await settings(c.env)});
});
async function saveAccount(env:Env,b:any){
 const id=String(b.id||'').trim(),name=String(b.name||'').trim(),token=String(b.token||'').trim(),edit=b.useTokenForDeploy===true?token:String(b.deployToken||'').trim(),quota=Number(b.quota||100000);
 if(!/^[a-f0-9]{32}$/i.test(id)||!name||name.length>100||token.length>2048||edit.length>2048||!Number.isSafeInteger(quota)||quota<1)throw Error('Account ID, tên, token hoặc quota không hợp lệ');
 const existing=await env.DB.prepare('SELECT token,deploy_token FROM accounts WHERE id=?').bind(id).first<{token:string;deploy_token:string|null}>();
 if(!token&&!existing)throw Error('Thiếu API Token');
 if(token)await cf(accountPath(id)+'/workers/scripts',token);
 if(b.useTokenForDeploy===true&&!edit&&!existing?.deploy_token)throw Error('Nhập API Token có quyền Workers Scripts Edit để bật deploy');
 if(edit&&edit!==token)await cf(accountPath(id)+'/workers/scripts',edit);
 const sealed=token?await seal(token,env.ENCRYPTION_KEY,id+':read'):existing!.token;
 const deployToken=b.removeDeploy?null:edit?await seal(edit,env.ENCRYPTION_KEY,id+':deploy'):existing?.deploy_token??null;
 await env.DB.prepare('INSERT INTO accounts(id,name,token,deploy_token,quota,enabled) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,token=excluded.token,deploy_token=excluded.deploy_token,quota=excluded.quota,enabled=excluded.enabled,attempted_at=0').bind(id,name,sealed,deployToken,quota,b.enabled===false?0:1).run();
}
app.post('/api/accounts',async c=>{const b=await c.req.json();await withLock(c.env,b.id,()=>saveAccount(c.env,b));return c.json({ok:true});});
app.post('/api/accounts/import',async c=>{const b=await c.req.json();if(!Array.isArray(b.accounts)||b.accounts.length<1||b.accounts.length>10)return fail(c,'Mỗi lô import từ 1–10 tài khoản');const results=[];for(const a of b.accounts){try{await withLock(c.env,a.id,()=>saveAccount(c.env,a));results.push({id:a.id,ok:true});}catch(e){results.push({id:a.id,ok:false,error:err(e)});}}return c.json({results});});
app.delete('/api/accounts/:id',async c=>{await withLock(c.env,c.req.param('id'),()=>c.env.DB.prepare('DELETE FROM accounts WHERE id=?').bind(c.req.param('id')).run());return c.json({ok:true});});
app.post('/api/accounts/:id/sync',async c=>{await withLock(c.env,c.req.param('id'),async()=>sync(c.env,await account(c.env,c.req.param('id'))));return c.json({ok:true});});
app.get('/api/accounts/:id/hourly',async c=>{
 const id=c.req.param('id');
 return c.json(await hourly(id,await readToken(c.env,await account(c.env,id))));
});
app.post('/api/tick',async c=>{await tick(c.env);return c.json({ok:true});});
app.put('/api/settings/telegram',async c=>{await saveBot(c.env,await c.req.json());return c.json({ok:true});});
app.put('/api/settings/schedule',async c=>{await saveSchedule(c.env,await c.req.json());return c.json({ok:true});});
app.post('/api/telegram/chats',async c=>c.json(await findChats(c.env,(await c.req.json()).token)));
app.post('/api/telegram/commands',async c=>{
 const {enable}=await c.req.json();
 if(typeof enable!=='boolean')return fail(c,'Thiếu trạng thái lệnh');
 return c.json(await configure(c.env,new URL(c.req.url).origin,enable));
});
app.post('/api/telegram/test',async c=>{if(!await telegram(c.env,'✅ Workers Manager: kiểm tra thông báo thành công.'))return fail(c,'Cần bật thông báo và lưu cấu hình Telegram');return c.json({ok:true});});
app.put('/api/workers/:id/:name/endpoint',async c=>{const {id,name}=c.req.param();const b=await c.req.json();const url=b.endpoint?validateEndpoint(String(b.endpoint)):null;await withLock(c.env,id,async()=>{await worker(c.env,id,name);return c.env.DB.prepare("UPDATE workers SET endpoint=?,status='unknown',failures=0,alerted=0,checked_at=NULL,latency=NULL,http_status=NULL WHERE account_id=? AND name=?").bind(url,id,name).run()});return c.json({ok:true});});
app.post('/api/workers/:id/:name/check',async c=>{const {id,name}=c.req.param();return c.json(await withLock(c.env,id,async()=>health(c.env,await worker(c.env,id,name))));});
app.get('/api/workers/:id/:name/logs',async c=>{const {id,name}=c.req.param();await worker(c.env,id,name);return c.json(await logs(id,name,await readToken(c.env,await account(c.env,id))));});
app.get('/api/workers/:id/:name/source',async c=>{const {id,name}=c.req.param();await worker(c.env,id,name);const a=await account(c.env,id);return c.json(await source(id,name,await readToken(c.env,a)));});
app.put('/api/workers/:id/:name/source',async c=>{
 const {id,name}=c.req.param();const b=await c.req.json();
 if(b.confirm!==name||typeof b.code!=='string'||!b.code.trim()||new TextEncoder().encode(b.code).length>512000||typeof b.revision!=='string')return fail(c,'Code hoặc xác nhận deploy không hợp lệ');
 await withLock(c.env,id,async()=>{await worker(c.env,id,name);const a=await account(c.env,id);if(!a.deploy_token)throw Error('Chưa bật quyền deploy cho tài khoản');await deploy(id,name,await open(a.deploy_token,c.env.ENCRYPTION_KEY,id+':deploy'),b.code,b.revision);await event(c.env,'info','Đã deploy code',id,name);});
 return c.json({ok:true});
});
app.all('/api/*',c=>fail(c,'API không tồn tại',404));
app.all('*',c=>c.env.ASSETS.fetch(c.req.raw));
export default {fetch:app.fetch,scheduled(_controller:ScheduledController,env:Env,ctx:ExecutionContext){ctx.waitUntil(tick(env).catch(e=>console.warn('Scheduled task failed:',err(e))));}};
