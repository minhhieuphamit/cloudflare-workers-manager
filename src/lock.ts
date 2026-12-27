export class AccountBusy extends Error {
 constructor(){super('Tài khoản này vẫn bận sau nhiều lần thử. Vui lòng thử lại sau ít phút.')}
}

// Retry acquisition only. Never replay a deploy or another side effect.
export async function withLock<T>(env:{DB:D1Database},id:string,fn:()=>Promise<T>,retries=7){
 const key='account:'+String(id||'').trim().toLowerCase();
 if(!/^account:[a-f0-9]{32}$/.test(key))throw Error('Account ID không hợp lệ');
 const owner=crypto.randomUUID();
 const claim=env.DB.prepare(`INSERT INTO locks(name,until,owner) VALUES(?,unixepoch()+240,?)
   ON CONFLICT(name) DO UPDATE SET until=excluded.until,owner=excluded.owner
   WHERE locks.until<=unixepoch()`).bind(key,owner);
 for(let i=0;;i++){
  if((await claim.run()).meta.changes)break;
  if(i>=retries)throw new AccountBusy();
  const delay=Math.min(250*2**i,2500)+Math.floor(Math.random()*150);
  await new Promise(resolve=>setTimeout(resolve,delay));
 }
 try{return await fn()}
 finally{await env.DB.prepare('DELETE FROM locks WHERE name=? AND owner=?').bind(key,owner).run()}
}
