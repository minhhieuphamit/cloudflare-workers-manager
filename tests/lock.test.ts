import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {withLock,AccountBusy} from '../src/lock.ts';
const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE locks(name TEXT PRIMARY KEY, until INTEGER NOT NULL, owner TEXT NOT NULL)');
const env={DB:{prepare:(sql:string)=>({bind:(...args:string[])=>({run:()=>({meta:db.prepare(sql).run(...args)})})})}};
const a='a'.repeat(32),b='b'.repeat(32);
test('different accounts proceed; same account waits then runs once',async()=>{
 const order:string[]=[];
 let waiting;
 await withLock(env,a,async()=>{
  waiting=withLock(env,a.toUpperCase(),async()=>order.push('retry'));
  await withLock(env,b,async()=>order.push('other'));
  assert.deepEqual(order,['other']);
 });
 await waiting;
 assert.deepEqual(order,['other','retry']);
});
test('busy timeout, release after failure and no replay',async()=>{
 let calls=0;
 await assert.rejects(withLock(env,a,async()=>{
  calls++;
  await assert.rejects(withLock(env,a,async()=>calls++,1),AccountBusy);
  throw Error('failed');
 }),/failed/);
 assert.equal(calls,1);
 await withLock(env,a,async()=>true,0);
});
test('expired lock can be claimed; release checks ownership',async()=>{
 db.prepare('INSERT INTO locks VALUES(?,0,?)').run('account:'+a,'old');
 await withLock(env,a,async()=>db.exec("UPDATE locks SET owner='new'"),0);
 assert.equal(db.prepare('SELECT owner FROM locks').get()?.owner,'new');
});
