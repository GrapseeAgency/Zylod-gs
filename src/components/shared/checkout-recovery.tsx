'use client'
import {useEffect,useRef,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {useAuthStore} from '@/store/auth-store'
import {Button} from '@/components/ui/button'
export type CheckoutIntent={key:string;body:string}
export type CheckoutReceipt={orderId:string;orderNumber:string;paymentStatus:string;paymentMethod?:string;totalAmount:number;shippingFee:number;couponApplied?:{code:string;discount:number}|null;promotionApplied?:{name:string;discount:number}|null;groupPoolDiscount?:{amount:number}|null}
export function isCheckoutReceipt(v:unknown):v is CheckoutReceipt{
 if(!v||typeof v!=='object')return false
 const r=v as Record<string,unknown>
 return typeof r.orderId==='string'&&!!r.orderId&&typeof r.orderNumber==='string'&&!!r.orderNumber&&typeof r.paymentStatus==='string'&&!!r.paymentStatus&&typeof r.totalAmount==='number'&&Number.isFinite(r.totalAmount)&&typeof r.shippingFee==='number'&&Number.isFinite(r.shippingFee)
}
// An attempt is only rehydrated from this tab's original buyer + checkout scope.
// Never show the previous scope for the render before the next effect runs.
export function usePendingCheckout(scope:string){
 const [state,setState]=useState<{scope:string;value:CheckoutIntent|null}>({scope:'',value:null})
 useEffect(()=>{
  let value:CheckoutIntent|null=null
  try{
   const raw=scope?JSON.parse(sessionStorage.getItem(scope)||'null'):null
   if(raw&&typeof raw.key==='string'&&typeof raw.body==='string')value={key:raw.key,body:raw.body}
  }catch{}
  setState({scope,value})
 },[scope])
 const save=(value:CheckoutIntent|null)=>{
  if(scope)try{if(value)sessionStorage.setItem(scope,JSON.stringify(value));else sessionStorage.removeItem(scope)}catch{}
  setState({scope,value})
 }
 return {pending:state.scope===scope?state.value:null,save}
}
type Line={productId?:string;quantity?:number;expectedUnitPrice?:number;expectedPurchaseBasis?:{unit?:string;bundleSize?:number|null};expectedVariantIdentity?:{variantName?:string;variantValue?:string;sku?:string|null}}
type Command=Line&{items?:Line[];shippingAddressId?:string;expectedShippingAddressRevision?:string;paymentMethod?:string;acceptSeparateShipping?:boolean;expectedShippingPrice?:number;shippingChoices?:{expectedPrice?:number}[];couponCode?:string}
export function CheckoutRecovery({intent,direct,owner,sending,error,onReceipt,onResubmit,onOrders}:{intent:CheckoutIntent;direct:boolean;owner:string;sending:boolean;error:string|null;onReceipt:(receipt:CheckoutReceipt)=>void;onResubmit:()=>void;onOrders:()=>void}){
 const {language}=useWebLocale(),bn=language==='bn',s=(en:string,b:string)=>bn?b:en
 const [phase,setPhase]=useState<'idle'|'checking'|'missing'|'unresolved'>('idle'),[detail,setDetail]=useState('')
 const controller=useRef<AbortController|null>(null)
 useEffect(()=>()=>{controller.current?.abort()},[])
 let cmd:Command|null=null
 try{const parsed=JSON.parse(intent.body);if(parsed&&typeof parsed==='object')cmd=parsed}catch{}
 const lines=cmd?.items??(cmd?.productId?[cmd]:[]),money=(n:number)=>'৳'+n.toLocaleString(bn?'bn-BD':'en-BD',{minimumFractionDigits:2,maximumFractionDigits:6})
 const payment:Record<string,string>={cod:s('Cash on delivery','পণ্য পাওয়ার পর নগদ'),wallet:s('Wallet','ওয়ালেট'),bank_transfer:s('Bank transfer','ব্যাংক ট্রান্সফার'),mobile_banking:s('Mobile banking','মোবাইল ব্যাংকিং')}
 const busy=phase==='checking'||sending
 async function check(){
  if(controller.current||sending||useAuthStore.getState().user?.id!==owner)return
  const c=new AbortController();controller.current=c;setPhase('checking');setDetail('')
  try{
   const r=await fetch(direct?'/api/orders/create-direct/receipt':'/api/orders/receipt',{method:'POST',credentials:'include',cache:'no-store',headers:{'Content-Type':'application/json','Idempotency-Key':intent.key},body:intent.body,signal:c.signal})
   const j=await r.json().catch(()=>null)
   if(c.signal.aborted||useAuthStore.getState().user?.id!==owner)return
   if(r.ok&&j?.success&&isCheckoutReceipt(j.data)){onReceipt(j.data);return}
   if(r.status===404&&j?.code==='CHECKOUT_RECEIPT_NOT_FOUND'){setPhase('missing');return}
   setPhase('unresolved')
   setDetail(r.status===401?s('Sign in to the original buyer account to check its receipt.','রসিদ দেখতে আগের ক্রেতা অ্যাকাউন্টে প্রবেশ করুন।'):r.status===409?s('The saved request and receipt do not match. Check your orders; do not place another order from this attempt.','সংরক্ষিত অনুরোধ ও রসিদ মিলছে না। আপনার অর্ডার দেখুন; এই চেষ্টা থেকে আর অর্ডার দেবেন না।'):s('The receipt could not be confirmed. You can check again without placing an order.','রসিদ নিশ্চিত করা যায়নি। অর্ডার না দিয়েই আবার খোঁজ করতে পারেন।'))
  }catch{if(!c.signal.aborted){setPhase('unresolved');setDetail(s('Connection interrupted. The outcome is unknown.','সংযোগ বিচ্ছিন্ন। অর্ডারের ফলাফল এখনো জানা যায়নি।'))}}
  finally{if(controller.current===c)controller.current=null}
 }
 return <main lang={language} className="mx-auto w-full max-w-lg space-y-4 p-4 sm:p-6" aria-live="polite">
  <h1 className="text-xl font-bold">{s('Check your last order','আপনার শেষ অর্ডারের খোঁজ নিন')}</h1>
  <p>{s('Check for the original order receipt. Checking does not place an order or make a payment.','আগের অর্ডারের রসিদ খুঁজুন। রসিদ খুঁজলে নতুন অর্ডার বা পেমেন্ট হয় না।')}</p>
  {detail&&<p role="alert">{detail}</p>}{error&&phase==='idle'&&<p role="alert">{error}</p>}
  <Button className="w-full h-auto min-h-11 whitespace-normal" disabled={busy} onClick={check}>{phase==='checking'?s('Checking…','খোঁজ চলছে…'):s('Check original receipt','আগের রসিদ খুঁজুন')}</Button>
  {phase==='missing'&&<section className="space-y-3 rounded-xl border p-3">
   <h2 className="font-semibold">{s('No receipt recorded yet','এখনো রসিদ নথিভুক্ত নেই')}</h2>
   <p>{s('The earlier request might still be processing. You can wait and check again.','আগের অনুরোধটি এখনো প্রক্রিয়াধীন থাকতে পারে। অপেক্ষা করে আবার খোঁজ নিতে পারেন।')}</p>
   {cmd&&lines.length>0&&cmd.expectedShippingAddressRevision&&<>
    <p>{s('Original request','আগের অনুরোধ')}: {payment[cmd.paymentMethod??'']??'—'}</p>
    <ul className="list-disc space-y-1 pl-5">{lines.map((l,i)=><li key={i} className="break-words">
     <span>{l.expectedVariantIdentity?.sku||l.productId}</span>{' · '}{l.quantity?.toLocaleString(bn?'bn-BD':'en-BD')}{' × '}{typeof l.expectedUnitPrice==='number'?money(l.expectedUnitPrice):'—'}
     {l.expectedPurchaseBasis?.unit&&<> / {typeof l.expectedPurchaseBasis.bundleSize==='number'&&l.expectedPurchaseBasis.bundleSize>1?l.expectedPurchaseBasis.bundleSize.toLocaleString(bn?'bn-BD':'en-BD')+' ':''}{l.expectedPurchaseBasis.unit}</>}
    </li>)}</ul>
    <p className="break-all">{s('Delivery address reference','ঠিকানার রেফারেন্স')}: {cmd.shippingAddressId}</p>
    {cmd.acceptSeparateShipping&&<p>{s('Separate supplier delivery charges were accepted; they are not included in the line prices.','সরবরাহকারীর পৃথক ডেলিভারি খরচে সম্মতি দেওয়া হয়েছিল; উপরের দামে তা অন্তর্ভুক্ত নয়।')}</p>}
    {(cmd.shippingChoices??(typeof cmd.expectedShippingPrice==='number'?[{expectedPrice:cmd.expectedShippingPrice}]:[])).map((v,i)=>typeof v.expectedPrice==='number'?<p key={i}>{s('Reviewed delivery charge','সম্মত ডেলিভারি খরচ')}: {money(v.expectedPrice)}</p>:null)}
    {cmd.couponCode&&<p>{s('Requested coupon','অনুরোধ করা কুপন')}: {cmd.couponCode}</p>}
    <p>{s('Only submit if you still want this exact order. If it has not already been filed, this can place it and charge your wallet if selected.','ঠিক এই অর্ডারটি এখনো চাইলে তবেই জমা দিন। আগে জমা না হলে অর্ডারটি তৈরি হবে এবং ওয়ালেট বেছে থাকলে টাকা কাটা হতে পারে।')}</p>
    <Button className="w-full h-auto min-h-11 whitespace-normal" disabled={busy} onClick={()=>{setPhase('idle');onResubmit()}}>{s('Submit this same order','ঠিক এই অর্ডারটি জমা দিন')}</Button>
   </>}
  </section>}
  <Button className="w-full h-auto min-h-11 whitespace-normal" variant="outline" disabled={busy} onClick={onOrders}>{s('View my orders','আমার অর্ডার দেখুন')}</Button>
 </main>
}

// The immutable receipt records filing-time state, not today's balance due.
// In particular, a later-paid bank/COD order must not prompt a second payment.
export function OriginalCheckoutReceipt({receipt:r,onOpen}:{receipt:CheckoutReceipt;onOpen:()=>void}){
 const {language}=useWebLocale(),bn=language==='bn',s=(en:string,b:string)=>bn?b:en
 const money=(n:number)=>'৳'+n.toLocaleString(bn?'bn-BD':'en-BD',{minimumFractionDigits:2,maximumFractionDigits:2})
 const state=r.paymentStatus==='unpaid'?s('Unpaid','অপরিশোধিত'):r.paymentStatus==='paid'?s('Paid','পরিশোধিত'):r.paymentStatus
 return <main lang={language} className="mx-auto w-full max-w-lg space-y-4 p-4 sm:p-6">
  <h1 className="text-xl font-bold">{s('Original order receipt','অর্ডারের আগের রসিদ')}</h1>
  <p>{s('This is the record from when the order was filed. Check the current order before taking any payment action.','এটি অর্ডার জমা দেওয়ার সময়ের নথি। পেমেন্টের কোনো পদক্ষেপ নেওয়ার আগে অর্ডারের বর্তমান অবস্থা দেখুন।')}</p>
  <dl className="space-y-2 rounded-xl border p-4">
   <div><dt>{s('Order number','অর্ডার নম্বর')}</dt><dd className="break-all font-semibold">{r.orderNumber}</dd></div>
   <div><dt>{s('Recorded order total','নথিভুক্ত অর্ডারের মোট')}</dt><dd>{money(r.totalAmount)}</dd></div>
   <div><dt>{s('Shipping recorded in that total','ওই মোটে অন্তর্ভুক্ত ডেলিভারি খরচ')}</dt><dd>{money(r.shippingFee)}</dd></div>
   <div><dt>{s('Payment status at filing','জমা দেওয়ার সময় পেমেন্টের অবস্থা')}</dt><dd>{state}</dd></div>
  </dl>
  <Button className="w-full min-h-11" onClick={onOpen}>{s('Open current order','অর্ডারের বর্তমান অবস্থা দেখুন')}</Button>
 </main>
}
