'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
type Mode='cancel'|'milestone'
type Line={id:string,quantity:number,purchaseBasis:{baseUnit:string,bundleSize:number|null}|null,pickingIdentity:{productName:string,recordedSku:string|null}|null}
type Stock={lineId:string,quantity:number,optionBefore:number|null,optionAfter:number|null,productBefore:number,productAfter:number,purchaseBasis:{baseUnit:string,bundleSize:number|null},originalPicking:{productName:string,recordedSku:string|null}}
type Row={shipmentId:string,orderId:string,status:string,paymentGate:string,nextMilestone:string|null,nextMilestoneUnavailable:string|null,lines:Line[]}
type Review={ownerId:string,supplierProfileId:string,row?:Row,orderId?:string,shipmentId?:string,source:string,reviewRevision:string,from:string,to?:string,waybillAfter?:string|null,reason?:string,stockRestorations?:Stock[],orderChargeReduction?:number,pendingInstructionEffect?:string,activeAssignmentsClosed?:number}
type Receipt=Review&{orderId:string,shipmentId:string,note?:string|null,trackingNumber?:string|null,recordedAt:string,independentCarrierScan?:boolean,refundIssued?:boolean}
const control='min-h-11 max-w-full rounded-lg border px-3 py-2 text-start text-sm disabled:opacity-55'
export function ReviewedSellerShipmentAction({orderId,shipmentId,mode,onCurrent}:{orderId:string;shipmentId:string;mode:Mode;onCurrent?:(id:string,status:string)=>void}){
 const account=useAuthStore(s=>s.isAuthenticated?s.user:null),token=useAuthStore(s=>s.token)
 return <ShipmentActionView key={JSON.stringify([account?.id,token,orderId,shipmentId,mode])} owner={account?.userType==='supplier'?account.id:null} token={token??null} orderId={orderId} shipmentId={shipmentId} mode={mode} onCurrent={onCurrent}/>
}
function ShipmentActionView({owner,token,orderId,shipmentId,mode,onCurrent}:{owner:string|null,token:string|null,orderId:string,shipmentId:string,mode:Mode,onCurrent?:(id:string,status:string)=>void}){
 const {language}=useWebLocale(),bn=language==='bn',t=(en:string,b:string)=>bn?b:en
 const locale=bn?'bn-BD':'en-BD',num=(v:number)=>v.toLocaleString(locale,{maximumFractionDigits:2}),{navigate}=useNavigationStore()
 const [row,show]=useState<Row|null>(null),[draft,edit]=useState(''),[waybill,track]=useState(''),[v,review]=useState<Review|null>(null),[done,original]=useState<Receipt|null>(null),[key,pending]=useState<string|null>(null)
 const [error,fail]=useState(''),[busy,wait]=useState(false),[notFound,missing]=useState(false),[reload,refresh]=useState(0)
 const alive=useRef(true),lock=useRef(false),scope='zylod:seller-shipment:'+JSON.stringify([owner,orderId,shipmentId,mode]),base='/api/supplier/fulfillment/'+mode
 const current=useCallback(()=>alive.current&&useAuthStore.getState().user?.id===owner,[owner])
 useEffect(()=>{alive.current=true;try{pending(sessionStorage.getItem(scope))}catch{fail('SESSION_STORAGE_UNAVAILABLE')}return()=>{alive.current=false}},[scope])
 useEffect(()=>{if(!owner||!token||!orderId||!shipmentId)return;const c=new AbortController();show(null);fetch('/api/supplier/fulfillment?'+new URLSearchParams({orderId,shipmentId}),{cache:'no-store',credentials:'include',headers:{Authorization:'Bearer '+token},signal:c.signal}).then(async r=>{const j=await r.json();if(c.signal.aborted||!current())return;if(!r.ok||j.data?.ownerId!==owner||j.data.row?.shipmentId!==shipmentId||j.data.row?.orderId!==orderId)throw Error(j.code||'SHIPMENT_UNAVAILABLE');show(j.data.row);onCurrent?.(shipmentId,j.data.row.status)}).catch(e=>{if(!c.signal.aborted&&current())fail(e.message)});return()=>c.abort()},[current,owner,token,orderId,shipmentId,reload,onCurrent])
 const status=(x:string|undefined|null)=>({pending:t('Awaiting confirmation','নিশ্চিতকরণের অপেক্ষায়'),confirmed:t('Confirmed','নিশ্চিত'),packed:t('Packed','প্যাক করা হয়েছে'),shipped:t('Seller-reported handoff','বিক্রেতার নথিভুক্ত হস্তান্তর'),delivered:t('Delivery recorded','ডেলিভারি নথিভুক্ত'),cancelled:t('Cancelled','বাতিল'),returned:t('Returned','ফেরত')}[x??'']??t('Not recorded','নথিভুক্ত নয়'))
 const issue=(s:string)=>({FINANCIAL_RECONCILIATION_REQUIRED:t('A payment or funds record needs reconciliation. No refund or cancellation was filed.','পেমেন্ট বা তহবিলের হিসাব মেলানো প্রয়োজন। বাতিল বা ফেরত নথিভুক্ত হয়নি।'),PAYMENT_CLAIM_PENDING:t('A transfer report is waiting for review.','একটি ট্রান্সফার প্রতিবেদনের পর্যালোচনা বাকি।'),CANCELLATION_REVIEW_CHANGED:t('The reviewed shipment or inventory changed. Check the current facts.','পর্যালোচিত চালান বা মজুত বদলেছে। বর্তমান তথ্য দেখুন।'),CHARGE_ALLOCATION_UNCONFIRMED:t('The order-level charges cannot safely be split between shipments.','অর্ডারের খরচ চালান অনুযায়ী নির্ভরযোগ্যভাবে ভাগ করা যাচ্ছে না।'),original_picking_unconfirmed:t('Original picking information is incomplete. Do not pack a substitute.','মূল প্যাকিং তথ্য অসম্পূর্ণ। বিকল্প পণ্য প্যাক করবেন না।'),payment_not_ready:t('The order is not eligible for fulfillment.','অর্ডার এখন পূরণের যোগ্য নয়।'),no_supplier_milestone:t('No next seller packing or handoff step.','বিক্রেতার পরবর্তী প্যাকিং বা হস্তান্তর ধাপ নেই।')}[s]??t('The operation is not confirmed.','কাজটি নিশ্চিত নয়।')+' ('+s+')')
 const body=()=>mode==='cancel'?{orderId,shipmentId,reason:draft.trim()}:{orderId,shipmentId,to:row?.nextMilestone,...(draft.trim()?{note:draft.trim()}:{}),...(row?.nextMilestone==='shipped'&&waybill.trim()?{trackingNumber:waybill.trim()}:{})}
 async function run(action:'review'|'file'|'receipt'){
  if(!owner||!token||!orderId||!shipmentId||lock.current||action==='file'&&!v||action==='receipt'&&!key)return
  lock.current=true;wait(true);fail('');const k=key??crypto.randomUUID()
  try{
   if(action==='file'){sessionStorage.setItem(scope,k);if(sessionStorage.getItem(scope)!==k)throw Error('SESSION_STORAGE_UNAVAILABLE');pending(k);missing(false)}
   const r=await fetch(base+'/'+action,{method:action==='receipt'?'GET':'POST',cache:'no-store',credentials:'include',headers:{Authorization:'Bearer '+token,...(action!=='review'?{'Idempotency-Key':k}:{}),...(action!=='receipt'?{'Content-Type':'application/json'}:{})},...(action==='receipt'?{}:{body:JSON.stringify({...body(),...(action==='file'?{reviewRevision:v!.reviewRevision,...(mode==='cancel'?{confirmCancel:true}:{confirmMilestone:true})}:{})})})})
   const j=await r.json();if(!current())return
   if(!r.ok){if(action==='receipt'&&r.status===404)missing(true);throw Error(j.code||'NOT_CONFIRMED')}
   const d=j.data,subject=d?.row??d
   if(d?.ownerId!==owner||!d.supplierProfileId||subject?.shipmentId!==shipmentId||subject?.orderId!==orderId||d.source!==('seller_'+(mode==='cancel'?'cancellation':'milestone')+'_'+(action==='review'?'review':'original')))throw Error('SHIPMENT_SCOPE_CHANGED')
   if(action==='review'){if(!d.reviewRevision)throw Error('REVIEW_MISSING');review(d)}
   else{if(!d.recordedAt)throw Error('ORIGINAL_UNCONFIRMED');original(d);review(null);missing(false);refresh(x=>x+1)}
  }catch(e){if(current()){fail((e as Error).message);if(action==='file')review(null)}}finally{if(current())wait(false);lock.current=false}
 }
 const disabled=mode==='cancel'?draft.trim().length<3||!['pending','confirmed'].includes(row?.status??''):!row?.nextMilestone
 const stock=(x:Stock)=><li key={x.lineId}>{x.originalPicking.productName} · {x.originalPicking.recordedSku??t('No recorded SKU','SKU নথিভুক্ত নেই')} · {num(x.quantity)} × {x.purchaseBasis.bundleSize?num(x.purchaseBasis.bundleSize)+' ':''}{x.purchaseBasis.baseUnit}<br/>{t('Catalog quantity','ক্যাটালগের পরিমাণ')}: {num(x.optionBefore??x.productBefore)} → {num(x.optionAfter??x.productAfter)}</li>
 return <section data-ship-action={mode} className="min-w-0 rounded-xl border bg-card p-4 space-y-3 [overflow-wrap:anywhere]">
  <h2 className="font-semibold">{mode==='cancel'?t('Review this shipment’s cancellation','এই চালানের বাতিল পর্যালোচনা'):t('Record this shipment’s next milestone','এই চালানের পরবর্তী ধাপ নথিভুক্ত করুন')}</h2>
  {!owner?<p>{t('An approved seller account is required.','অনুমোদিত বিক্রেতার অ্যাকাউন্ট প্রয়োজন।')}</p>:!orderId||!shipmentId?<button className={control} onClick={()=>navigate('seller-order-management')}>{t('Choose an exact shipment','নির্দিষ্ট চালান বাছুন')}</button>:<>
  {row&&<p>{t('Shipment','চালান')}: {row.shipmentId} · {status(row.status)}</p>}
  {key&&!done&&<div data-ship-recovery className="space-y-2"><p>{t('A filing may already exist. Read its original before doing anything else.','রেকর্ড ইতিমধ্যে থাকতে পারে। অন্য কিছু করার আগে মূল রেকর্ড পড়ুন।')}</p><button className={control} disabled={busy} onClick={()=>void run('receipt')}>{t('Read original record','মূল রেকর্ড পড়ুন')}</button>{notFound&&<p>{t('No original was found yet. A new review keeps the same request key.','এখনও মূল রেকর্ড নেই। আবার পর্যালোচনায় একই অনুরোধ নম্বর থাকবে।')}</p>}</div>}
  {row&&!done&&(!key||notFound)&&!v&&<div className="space-y-2">
  {mode==='milestone'&&!row.nextMilestone?<p>{issue(row.nextMilestoneUnavailable??'no_supplier_milestone')}</p>:<>
  <label className="block">{mode==='cancel'?t('Why must this exact shipment be cancelled?','কেন এই চালানটি বাতিল করবেন?'):t('Seller note (optional)','বিক্রেতার মন্তব্য (ঐচ্ছিক)')}<textarea data-ship-note className="block w-full min-h-16 rounded-lg border p-2" maxLength={500} value={draft} onChange={e=>edit(e.target.value)}/></label>
  {mode==='milestone'&&row.nextMilestone==='shipped'&&<label className="block">{t('Actual waybill if recorded','চালান নম্বর থাকলে লিখুন')}<input data-ship-waybill maxLength={120} className="block w-full min-h-11 rounded border px-2" value={waybill} onChange={e=>track(e.target.value)}/></label>}
  <button data-ship-preview className={control} disabled={busy||disabled} onClick={()=>void run('review')}>{t('Preview exact change','পরিবর্তন পর্যালোচনা')}</button></>}</div>}
  {v&&<div data-ship-review className="rounded-lg bg-muted p-3 space-y-2"><strong>{status(v.from)} → {status(mode==='cancel'?'cancelled':v.to)}</strong>
   {v.row?.lines&&<ul className="list-disc ps-5">{v.row.lines.map(l=><li key={l.id}>{l.pickingIdentity?.productName} · {l.pickingIdentity?.recordedSku??t('No recorded SKU','SKU নথিভুক্ত নেই')} · {num(l.quantity)} × {l.purchaseBasis?.bundleSize?num(l.purchaseBasis.bundleSize)+' ':''}{l.purchaseBasis?.baseUnit}</li>)}</ul>}
   {v.stockRestorations&&<ul className="list-disc ps-5">{v.stockRestorations.map(stock)}</ul>}
   {mode==='cancel'?<p>{t('Unpaid order charge reduction','অপরিশোধিত অর্ডারের চার্জ কমবে')}: {num(v.orderChargeReduction!)} · {t('No money is returned or transferred.','কোনো টাকা ফেরত বা স্থানান্তর হবে না।')}</p>:<p>{t('This is your seller record, not a carrier scan, buyer acceptance or settlement.','এটি বিক্রেতার রেকর্ড; পরিবহনকারীর স্ক্যান, ক্রেতার স্বীকৃতি বা নিষ্পত্তি নয়।')}</p>}
   {draft.trim()&&<p>{draft}</p>}{v.waybillAfter&&<p>{v.waybillAfter}</p>}<button data-ship-back className={control} disabled={busy} onClick={()=>review(null)}>{t('Back without filing','রেকর্ড না করে ফিরে যান')}</button> <button data-ship-file className={control} disabled={busy} onClick={()=>void run('file')}>{t('Confirm this exact change','এই পরিবর্তন নিশ্চিত করুন')}</button></div>}
  {done&&<article data-ship-original={done.shipmentId} className="rounded-lg border p-3"><strong>{t('Original seller record','বিক্রেতার মূল রেকর্ড')}</strong><p>{status(done.from)} → {status(done.to)} · {new Date(done.recordedAt).toLocaleString(locale,{timeZone:'Asia/Dhaka'})}</p><p>{done.reason??done.note} {done.trackingNumber??''}</p>{done.stockRestorations&&<ul>{done.stockRestorations.map(stock)}</ul>}<button className={control} onClick={()=>{sessionStorage.removeItem(scope);pending(null);original(null);edit('');track('');refresh(n=>n+1)}}>{t('Return to current shipment','বর্তমান চালানে ফিরুন')}</button></article>}
  {error&&<p role="alert">{issue(error)}</p>}{!row&&!key&&!done&&<button className={control} onClick={()=>{fail('');refresh(n=>n+1)}}>{t('Reload exact shipment','নির্দিষ্ট চালান আবার দেখুন')}</button>}
  </>}
 </section>
}
