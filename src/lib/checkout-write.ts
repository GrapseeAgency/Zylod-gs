import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'

/** A busy database is not a stock or payment error. The caller can safely
 * recover a keyed checkout's receipt without inventing another order. */
export class CheckoutBusyError extends Error {
  constructor() { super('Checkout is temporarily busy.'); this.name = 'CheckoutBusyError' }
}
function code(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
}
export function isCheckoutBusy(error: unknown): boolean {
  return error instanceof CheckoutBusyError || ['P1008','P2024','P2028','P2034'].includes(code(error))
}
function definitelyRetryable(error: unknown, keyed: boolean): boolean {
  const c=code(error)
  if(c==='P2034') return true // serialization/write conflict rolled back
  if(!keyed) return false // never replay an ambiguous unkeyed order
  if(c==='P1008'||c==='P2024') return true
  if(c==='P2028' && error instanceof Error) {
    // Only retry failed acquisition or a query on an expired transaction. A
    // general commit/transport failure may be ambiguous; resolve via receipt.
    return /unable to start a transaction|query cannot be executed on an expired transaction|transaction has expired/i.test(error.message)
  }
  return false
}
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))

/** Longer bounded transaction deadline for real order/price/stock/ledger
 * snapshots; retry at most once on a known timeout/serialization rollback.
 * Every callback must contain only DB work, never external payments or sends.
 */
export async function checkoutTransaction<T>(keyed:boolean, work:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T>{
  try {
    return await db.$transaction(work,{maxWait:8_000,timeout:20_000})
  } catch(error) {
    if(!definitelyRetryable(error,keyed)) throw error
    await sleep(50+Math.floor(Math.random()*100))
    return db.$transaction(work,{maxWait:8_000,timeout:20_000})
  }
}

const globalForCheckout=globalThis as unknown as { zylodCheckoutInFlight?:Map<string,Promise<void>> }
const inflight=globalForCheckout.zylodCheckoutInFlight??=new Map<string,Promise<void>>()

/** Coalesce simultaneous requests for the SAME buyer and retry key on this
 * process, including cart versus Buy Now. The existing database unique key
 * and saved request fingerprint remain the cross-process source of truth.
 * Do not hold any DB transaction while waiting for another HTTP request.
 */
export async function acquireCheckoutKey(buyerId:string,key:string|null):Promise<()=>void>{
  if(!key)return()=>{}
  const composite=buyerId+'\x00'+key
  const deadline=Date.now()+25_000
  while(inflight.has(composite)){
    const previous=inflight.get(composite)!
    const remaining=deadline-Date.now()
    if(remaining<=0)throw new CheckoutBusyError()
    let timer:ReturnType<typeof setTimeout>|undefined
    try{
      await Promise.race([previous,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new CheckoutBusyError()),remaining)})])
    }finally{if(timer)clearTimeout(timer)}
  }
  let finish!:()=>void
  const done=new Promise<void>(resolve=>{finish=resolve})
  inflight.set(composite,done)
  let released=false
  return()=>{
    if(released)return
    released=true
    if(inflight.get(composite)===done)inflight.delete(composite)
    finish()
  }
}
