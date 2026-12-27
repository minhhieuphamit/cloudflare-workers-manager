const enc = new TextEncoder();
const dec = new TextDecoder();
export const b64 = (x: Uint8Array) => btoa(String.fromCharCode(...x));
export const unb64 = (x: string) => Uint8Array.from(atob(x),c=>c.charCodeAt(0));
export const random = () => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g,c=>({'+' : '-', '/':'_', '=':''}[c]!));
export async function hash(x:string) { return new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(x))); }
export async function equal(a:string,b:string) { const x=await hash(a),y=await hash(b); let n=0; for(let i=0;i<x.length;i++)n|=x[i]^y[i]; return n===0; }
async function key(secret:string) {const bytes=unb64(secret); if(bytes.length!==32)throw Error('ENCRYPTION_KEY phải là 32 byte Base64'); return crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);}
export async function seal(value:string,secret:string,context:string) { const iv=crypto.getRandomValues(new Uint8Array(12)); const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(context)},await key(secret),enc.encode(value)); return b64(iv)+'.'+b64(new Uint8Array(data)); }
export async function open(value:string,secret:string,context:string) {const [iv,data]=value.split('.'); return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:enc.encode(context)},await key(secret),unb64(data))); }
async function sign(value:string,secret:string) { const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return b64(new Uint8Array(await crypto.subtle.sign('HMAC',k,enc.encode(value)))); }
export async function session(secret:string,now=Date.now()){const data=(now+8*3600*1000)+'.'+random();return data+'.'+await sign(data,secret);}
export async function validSession(value:string|undefined,secret:string,now=Date.now()){if(!value||!secret)return false; const p=value.split('.');return p.length===3&&Number(p[0])>now&&Number(p[0])<=now+8*3600*1000&&await equal(p[2],await sign(p.slice(0,2).join('.'),secret));}
