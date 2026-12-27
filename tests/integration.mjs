// Run after: npx wrangler deploy --dry-run --outdir .test-bundle
// Local SQLite emulates the D1 methods used by the application; no real cloud API calls.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {default:app}=await import(pathToFileURL(resolve(process.argv[2]||'.test-bundle/index.js')).href);
const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));
db.exec(readFileSync(new URL('../migrations/0002_settings.sql',import.meta.url),'utf8'));
const DB={prepare(sql){let args=[];const q={bind(...a){args=a;return q},async first(){return db.prepare(sql).get(...args)??null},async all(){return {results:db.prepare(sql).all(...args)}},async run(){const r=db.prepare(sql).run(...args);return{meta:{changes:r.changes}}}};return q},async batch(queries){db.exec('BEGIN');try{const result=[];for(const q of queries)result.push(await q.run());db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}};
const env={DB,ADMIN_PASSWORD:'local-smoke-password-12345',SESSION_SECRET:'local-smoke-session-secret-123456789',ENCRYPTION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64')};
const id='a'.repeat(32),name='test-worker',day=new Date().toISOString().slice(0,10);
const testBot='123456:'+ 'x'.repeat(35);
let updates=[{message:{chat:{id:123,first_name:'Lan'},text:'private'}},{message:{chat:{id:-12,title:'Group'}}},{message:{chat:{id:123,first_name:'Lan'}}}];
let hook={},menu=[];
const original=globalThis.fetch;
globalThis.fetch=async(url,opts)=>{
 if(url.startsWith('https://api.telegram.org/bot'+testBot+'/')){
 const method=url.split('/').pop(),data=JSON.parse(opts.body);
 if(method==='setWebhook')hook=data;
 if(method==='setMyCommands')menu=data.commands;
 if(method==='deleteWebhook')hook={};
 if(method==='deleteMyCommands')menu=[];
 if(method==='getWebhookInfo')return Response.json({ok:true,result:{url:hook.url||''}});
 if(method==='getMyCommands')return Response.json({ok:true,result:menu});
 if(['setWebhook','setMyCommands','deleteWebhook','deleteMyCommands'].includes(method))return Response.json({ok:true,result:true});
 }
 if(url==='https://api.telegram.org/bot'+testBot+'/getUpdates'){
  assert.deepEqual(JSON.parse(opts.body),{limit:100,timeout:0});
  return updates?Response.json({ok:true,result:updates}):new Response('',{status:409});
 }
 if(url==='https://api.telegram.org/bot'+testBot+'/sendMessage')return Response.json({ok:true});
 const u=String(url);
 if(u.endsWith('/workers/scripts'))return Response.json({success:true,result:[{id:name,modified_on:new Date().toISOString()}]});
 if(u.endsWith('/graphql'))return Response.json({data:{viewer:{accounts:[{workersInvocationsAdaptive:[{dimensions:{scriptName:name},sum:{requests:123,errors:4}}]}]}}});
 if(u==='https://test.sub.workers.dev/health')return new Response('ok',{status:200});
 throw Error('Unexpected fetch '+u);
};
let cookie='';
async function request(path,method='GET',data,origin='https://local.example') {
 const r=await app.fetch(new Request('https://local.example/api'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie,'CF-Connecting-IP':'192.0.2.1'},body:method==='GET'?undefined:JSON.stringify(data||{})}),env,{});
 return {status:r.status,headers:r.headers,json:await r.json()};
}
try{
 assert.equal((await request('/settings/schedule','PUT',{})).status,401);
 assert.equal((await request('/telegram/chats','POST')).status,401);
 assert.equal((await request('/dashboard')).status,401);
 assert.equal((await request('/login','POST',{password:env.ADMIN_PASSWORD},'https://bad.example')).status,403);
 assert.equal((await request('/login','POST',{password:'bad'})).status,401);
 const auth=await request('/login','POST',{password:env.ADMIN_PASSWORD});
 assert.equal(auth.status,200);cookie=auth.headers.get('Set-Cookie').split(';')[0];assert.match(auth.headers.get('Set-Cookie'),/HttpOnly/i);

 assert.equal((await request('/live')).status,426);
 const {LiveHub}=await import(pathToFileURL(resolve(process.argv[2]||'.test-bundle/index.js')).href);
 const frames=[];let alarms=0,clients=[];
 const hub=new LiveHub({getWebSockets:()=>clients,storage:{async setAlarm(){alarms++},async get(){}}},env);
 await hub.alarm();assert.equal(alarms,0);
 const socket={readyState:1,deserializeAttachment:()=>({expires:Date.now()+8000}),send:x=>frames.push(x)};
 let expired=false;
 clients=[socket,socket,{deserializeAttachment:()=>({expires:1}),close:()=>{expired=true}}];
 await hub.alarm();assert.equal(alarms,1);assert.equal(frames.length,2);assert.equal(frames[0],frames[1]);assert.ok(expired);
 const prefs=async()=> (await request('/dashboard')).json.settings;
 assert.equal((await prefs()).syncMinutes,15);
 const lookup=(token='')=>request('/telegram/chats','POST',{token});
 assert.equal((await lookup()).status,400);
 assert.deepEqual((await lookup(testBot)).json,{chats:[{id:'123',name:'Lan'},{id:'-12',name:'Group'}],full:false});
 assert.equal((await prefs()).hasToken,false);
 const schedule={accounts:4,checks:7,healthMinutes:10,syncMinutes:25};
 assert.equal((await request('/settings/schedule','PUT',{...schedule,healthMinutes:7})).status,400);
 assert.equal((await request('/settings/schedule','PUT',schedule)).status,200);
 assert.equal((await prefs()).healthMinutes,10);
 assert.equal((await request('/settings/telegram','PUT',{token:testBot,chat:'-12345',enabled:true})).status,200);
 assert.equal((await lookup()).json.chats.length,2);
 updates=[];assert.deepEqual((await lookup()).json.chats,[]);
 updates=null;assert.match((await lookup()).json.error,/webhook/);
 assert.equal(JSON.stringify(await prefs()).includes(testBot),false);
 const stored=db.prepare("SELECT value FROM manager_settings WHERE name='telegram'").get().value;
 assert.ok(!stored.includes(testBot)&&!stored.includes('-12345'));
 assert.equal((await request('/settings/telegram','PUT',{token:'',chat:'-12346',enabled:true})).status,200);
 assert.equal((await request('/telegram/test','POST')).status,200);
 assert.equal((await request('/settings/telegram','PUT',{chat:'-12346',enabled:false})).status,200);
 assert.equal((await request('/telegram/test','POST')).status,400);

 assert.equal((await request('/accounts','POST',{id,name:'Nick test',token:'fake-test-token',quota:100000})).status,200);
 assert.notEqual(db.prepare('SELECT token FROM accounts').get().token,'fake-test-token');
 assert.equal((await request('/accounts/'+id+'/sync','POST')).status,200);
 let result=await request('/dashboard');
 assert.equal(result.json.accounts[0].requests,123);assert.equal(result.json.accounts[0].metrics_day,day);assert.equal(result.json.workers[0].errors,4);
 assert.equal(JSON.stringify(result.json).includes('fake-test-token'),false);
 assert.equal((await request('/workers/'+id+'/'+name+'/endpoint','PUT',{endpoint:'https://test.sub.workers.dev/health'})).status,200);
 assert.equal((await request('/workers/'+id+'/'+name+'/check','POST')).json.status,'up');
 assert.equal((await request('/workers/'+id+'/'+name+'/source','PUT',{code:'alert(1)',confirm:name,revision:'x'})).status,400);
 assert.equal((await request('/settings/telegram','PUT',{chat:'12345',enabled:true})).status,200);
 const enable=await request('/telegram/commands','POST',{enable:true});
 assert.equal(enable.json.active,true);
 assert.equal(menu.length,7);
 assert.equal((await prefs()).commands,true);
 assert.equal(JSON.stringify(await prefs()).includes(hook.secret_token),false);
 const send=(text,from=12345,secret=hook.secret_token,type='private')=>app.fetch(new Request('https://local.example/telegram/updates',{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify({message:{text,from:{id:from},chat:{id:12345,type}}})}),env,{});
 assert.equal((await send('/status',12345,'bad')).status,403);
 assert.equal(await (await send('/status',987)).text(),'OK');
 assert.equal(await (await send('/status',12345,hook.secret_token,'group')).text(),'OK');
 for(const item of menu){
 const reply=await (await send('/'+item.command)).json();
 assert.equal(reply.chat_id,'12345');
 assert.equal(reply.method,'sendMessage');
 assert.ok(reply.text&&!reply.text.includes(testBot));
 }
 assert.match((await (await send('/worker 1')).json()).text,/test-worker/);
 await send('/start');
 assert.equal((await lookup()).json.chats[0].id,'12345');
 assert.equal((await request('/telegram/commands','POST',{enable:false})).json.active,false);
 assert.equal((await prefs()).commands,false);
 assert.equal((await request('/accounts/'+id,'DELETE')).status,200);
 result=await request('/dashboard');assert.equal(result.json.workers.length,0);
 assert.equal((await request('/logout','POST')).status,200);
 console.log('Integration smoke test passed: auth, origin, token encryption, sync, metrics, health, deploy guard, delete and logout.');
}finally{globalThis.fetch=original;db.close();}
