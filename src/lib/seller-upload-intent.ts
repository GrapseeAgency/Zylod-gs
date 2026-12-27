/** Serialize same explicit seller upload intent on this server process
 * without holding a DB transaction while another request finishes. The
 * persisted supplier/key unique constraint protects across processes. */
const root=globalThis as unknown as {zylodSellerUploadIntents?:Map<string,Promise<void>>}
const pending=root.zylodSellerUploadIntents??=new Map<string,Promise<void>>()
export class SellerUploadBusy extends Error { constructor(){super('Upload outcome is not confirmed. Retry the same file and upload intent.');this.name='SellerUploadBusy'} }
export async function acquireSellerUpload(supplierId:string,key:string|null):Promise<()=>void>{
  if(!key)return()=>{}
  const composite=supplierId+'\x00'+key,deadline=Date.now()+25_000
  while(pending.has(composite)){
    const previous=pending.get(composite)!,remaining=deadline-Date.now()
    if(remaining<=0)throw new SellerUploadBusy()
    let timer:ReturnType<typeof setTimeout>|undefined
    try{await Promise.race([previous,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new SellerUploadBusy()),remaining)})])}
    finally{if(timer)clearTimeout(timer)}
  }
  let finish!:()=>void
  const done=new Promise<void>(resolve=>{finish=resolve})
  pending.set(composite,done)
  return()=>{if(pending.get(composite)===done)pending.delete(composite);finish()}
}
