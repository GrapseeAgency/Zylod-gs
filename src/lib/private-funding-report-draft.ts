'use client'
/** IndexedDB stores an opaque key and non-extractable local signing key, not
 * the remittance reference. Different terms cannot reuse an unresolved filing. */
export type FundingReport={ownerId:string;method:string;amount:string;transactionReference:string;confirmAlreadyTransferred:true}
export type FundingRef={owner:string;key:string;signer:CryptoKey;proof:string}
const open=()=>new Promise<IDBDatabase>((ok,no)=>{const q=indexedDB.open('zylod-private-funding-originals',1);q.onupgradeneeded=()=>q.result.createObjectStore('refs',{keyPath:'owner'});q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)})
async function op<T>(mode:IDBTransactionMode,f:(s:IDBObjectStore)=>IDBRequest<T>){const d=await open();try{return await new Promise<T>((ok,no)=>{const t=d.transaction('refs',mode),q=f(t.objectStore('refs'));t.oncomplete=()=>ok(q.result);t.onerror=()=>no(t.error);t.onabort=()=>no(t.error)})}finally{d.close()}}
export const fundingRef=async(id:string):Promise<FundingRef|null>=>await op('readonly',s=>s.get(id))??null
const sign=async(k:CryptoKey,c:FundingReport)=>Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(JSON.stringify([c.ownerId,c.method,c.amount,c.transactionReference,true])))),n=>n.toString(16).padStart(2,'0')).join('')
export const matchesFunding=async(r:FundingRef,c:FundingReport)=>r.proof===await sign(r.signer,c)
export async function persistFunding(c:FundingReport){const old=await fundingRef(c.ownerId);if(old)return {r:old,created:false};const signer=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']),r={owner:c.ownerId,key:crypto.randomUUID(),signer,proof:await sign(signer,c)};try{await op('readwrite',s=>s.add(r));return {r,created:true}}catch(e){const other=await fundingRef(c.ownerId);if(other)return {r:other,created:false};throw e}}
export async function clearFunding(r:FundingRef){const d=await open();try{await new Promise<void>((ok,no)=>{const t=d.transaction('refs','readwrite'),s=t.objectStore('refs'),q=s.get(r.owner);q.onsuccess=()=>{if(q.result?.key===r.key)s.delete(r.owner)};t.oncomplete=()=>ok();t.onerror=()=>no(t.error);t.onabort=()=>no(t.error)})}finally{d.close()}}
