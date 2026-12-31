'use client'
// Persist only an opaque original reference, nonsecret reviewed metadata and a
// non-extractable signing key. No raw old or new TIN or ordinary TIN hash.
export type TaxBasis={revision:number;masked:string|null;verificationStatus:string;reviewSnapshot:string}
type Identity={ownerId:string;supplierProfileId:string;expected:TaxBasis}
type Ref=Identity&{slot:string;key:string;proof:string;signer:CryptoKey}
const database=()=>new Promise<IDBDatabase>((res,rej)=>{const q=indexedDB.open('zylod-private-tax-originals',1);q.onupgradeneeded=()=>q.result.createObjectStore('originals',{keyPath:'slot'});q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})
async function transact<T>(mode:IDBTransactionMode,action:(s:IDBObjectStore)=>IDBRequest<T>){const d=await database();try{return await new Promise<T>((ok,no)=>{const t=d.transaction('originals',mode),q=action(t.objectStore('originals'));t.oncomplete=()=>ok(q.result);t.onabort=()=>no(t.error??Error('private storage unavailable'));t.onerror=()=>no(t.error??Error('private storage unavailable'))})}finally{d.close()}}
export async function taxRef(id:string){return (await transact('readonly',s=>s.get(id))??null) as Ref|null}
export async function clearTaxRef(id:string,key:string){const d=await database();try{await new Promise<void>((ok,no)=>{const t=d.transaction('originals','readwrite'),s=t.objectStore('originals'),q=s.get(id);q.onsuccess=()=>{if(q.result?.key===key)s.delete(id)};t.oncomplete=()=>ok();t.onabort=()=>no(t.error);t.onerror=()=>no(t.error)})}finally{d.close()}}
const bytes=(s:Identity,tin:string)=>new TextEncoder().encode(JSON.stringify([s.ownerId,s.supplierProfileId,s.expected.revision,s.expected.masked,s.expected.verificationStatus,s.expected.reviewSnapshot,tin]))
async function sign(signer:CryptoKey,s:Identity,tin:string){return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',signer,bytes(s,tin))),v=>v.toString(16).padStart(2,'0')).join('')}
export const sameTaxRef=async(r:Ref,s:Identity,tin:string)=>r.proof===await sign(r.signer,s,tin)
export async function putTaxRef(s:Identity,tin:string){const old=await taxRef(s.ownerId);if(old)return {created:false,ref:old};const signer=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign']),r:Ref={...s,slot:s.ownerId,key:crypto.randomUUID(),signer,proof:await sign(signer,s,tin)}
 try{await transact('readwrite',st=>st.add(r));return {created:true,ref:r}}catch(e){const concurrent=await taxRef(s.ownerId);if(concurrent)return {created:false,ref:concurrent};throw e}}
