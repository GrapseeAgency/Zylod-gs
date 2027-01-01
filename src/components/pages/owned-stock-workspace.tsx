'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
type Sku={productId:string;variantId:string|null;productName:string;productSku:string|null;variantName:string|null;variantValue:string|null;variantSku:string|null;unit:string;bundleSize:number|null;catalogQuantity:number|null;productTotal:number|null;threshold:number|null;thresholdSource:string;alert:string}
type Detail={row:Sku;warehouse:{status:string;currentUnallocatedQuantity:number|null;locations:{warehouseId:string;name:string;currentQuantity:number|null;lastRecordedQuantity:number|null}[]}}
type RecordLine={id:string;line:number;source:string;at:string|null;actorRole:string|null;before:number|null;after:number|null;reason:string|null}
type Original={ownerId:string;productId:string;variantId:string|null;productName:string;reason:string;before:number;after:number;recordedAt:string;source:string}
type Review={reviewRevision:string;reason:string;before:number;after:number;productBefore:number;productAfter:number}
const route='/api/supplier/inventory'
const identity=(r:Pick<Sku,'productId'|'variantId'>)=>JSON.stringify([r.productId,r.variantId])
const parameters=(r:Pick<Sku,'productId'|'variantId'>)=>new URLSearchParams({productId:r.productId,...r.variantId?{variantId:r.variantId}:{}})
export function OwnedStockWorkspace({initial='all',onLegacy}:{initial?:string;onLegacy?:()=>void}){
 const user=useAuthStore(s=>s.isAuthenticated?s.user:null);return <Scope key={user?.id??'guest'} owner={user?.id??''} initial={initial} onLegacy={onLegacy}/>
}
function Scope({owner,initial,onLegacy}:{owner:string;initial:string;onLegacy?:()=>void}){
 const token=useAuthStore(s=>s.token),lang=useWebLocale().language,{goBack,navigate}=useNavigationStore(),bn=lang==='bn'
 const t=(a:string,b:string)=>bn?b:a,n=(v:number|null)=>v===null?t('Not recorded','নথিভুক্ত নেই'):v.toLocaleString(bn?'bn-BD':'en-BD',{maximumFractionDigits:6})
 const when=(s:string|null)=>s?new Date(s).toLocaleString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'}):t('Time not recorded','সময় নথিভুক্ত নেই')
 const [query,search]=useState(''),[q,apply]=useState(''),[state,filter]=useState(initial),[rows,setRows]=useState<Sku[]>([]),[total,setTotal]=useState<number|null>(null),[next,paging]=useState<string|null>(null)
 const [exact,select]=useState<Detail|null>(null),[logs,history]=useState<RecordLine[]>([]),[hNext,hPaging]=useState<string|null>(null)
 const [qty,quantity]=useState(''),[memo,reason]=useState(''),[preview,review]=useState<Review|null>(null),[err,fail]=useState(''),[busy,pause]=useState(false)
 const [key,pending]=useState<string|null>(null),[missing,absent]=useState(false),[receipt,original]=useState<Original|null>(null),[old,legacy]=useState(false)
 const keySlot='zylod:approved-restock:'+owner,epoch=useRef(0),listSeq=useRef(0),live=useRef(true),lock=useRef(false)
 useEffect(()=>{live.current=true;try{pending(localStorage.getItem(keySlot));legacy(!!localStorage.getItem('zylod-pending-inventory-adjustment:'+owner))}catch{fail('STORAGE_UNAVAILABLE')}return()=>{live.current=false;epoch.current++;listSeq.current++}},[owner,keySlot])
 const call=useCallback(async(url:string,body?:object,k?:string)=>{const r=await fetch(url,{method:body?'POST':'GET',credentials:'include',cache:'no-store',headers:{...token?{Authorization:'Bearer '+token}:{},...body?{'Content-Type':'application/json'}:{},...k?{'Idempotency-Key':k}:{}},...body?{body:JSON.stringify(body)}:{}}),j=await r.json();if(!r.ok||j.data?.ownerId!==owner)throw Error(j.code||'STOCK_UNAVAILABLE');return j.data},[owner,token])
 const list=useCallback(async(after?:string)=>{const op=++listSeq.current;if(!after){setRows([]);paging(null);setTotal(null)}
  try{const j=await call(route+'/register?'+new URLSearchParams({q,state,limit:'12',...after?{after}:{}}));if(!live.current||op!==listSeq.current)return
   setRows(prev=>after?[...prev,...j.rows.filter((x:Sku)=>!prev.some(y=>identity(y)===identity(x)))]:j.rows);setTotal(j.totalMatching);paging(j.next)
  }catch(e){if(live.current&&op===listSeq.current)fail((e as Error).message)}
 },[call,q,state])
 useEffect(()=>{void list();return()=>{listSeq.current++}},[list])
 function reset(){epoch.current++;select(null);history([]);hPaging(null);review(null);quantity('');reason('');fail('')}
 async function getLines(row:Sku,op:number,after?:string){const p=parameters(row);p.set('limit','10');if(after)p.set('after',after);const j=await call(route+'/history?'+p);if(!live.current||epoch.current!==op)return;history(prev=>after?[...prev,...j.rows]:j.rows);hPaging(j.next)}
 async function detail(row:Sku){
  reset();const op=epoch.current
  try{const j=await call(route+'/register?'+parameters(row));if(!live.current||op!==epoch.current)return;if(identity(j.row)!==identity(row))throw Error('STOCK_ITEM_NOT_FOUND');select(j);await getLines(j.row,op)}
  catch(e){if(live.current&&epoch.current===op)fail((e as Error).message)}
 }
 async function act(mode:'review'|'file'|'receipt'){
  if(lock.current||(!exact&&mode!=='receipt')||(mode==='file'&&!preview)||((key||old)&&mode!=='receipt')||(mode==='receipt'&&!key))return
  const op=epoch.current;lock.current=true;pause(true);fail('');absent(false)
  try{
   if(mode==='receipt'){const v=await call(route+'/restock/receipt',undefined,key!);if(!live.current)return;if(v.source!=='reviewed_seller_restock')throw Error('RESTOCK_ORIGINAL_UNAVAILABLE');original(v);localStorage.removeItem(keySlot);pending(null);return}
   const input={productId:exact!.row.productId,variantId:exact!.row.variantId,quantity:qty,reason:memo}
   if(mode==='review'){const v=await call(route+'/restock/review',input);if(!live.current||epoch.current!==op)return;if(identity(v.row)!==identity(exact!.row)||typeof v.reviewRevision!=='string')throw Error('REVIEW_CHANGED');review(v);return}
   const k=crypto.randomUUID();localStorage.setItem(keySlot,k);if(localStorage.getItem(keySlot)!==k)throw Error('ORIGINAL_STORAGE_UNAVAILABLE');pending(k)
   const v=await call(route+'/restock/file',{...input,reviewRevision:preview!.reviewRevision,confirmRestock:true},k)
   if(!live.current)return;original(v);localStorage.removeItem(keySlot);pending(null);review(null);await detail(exact!.row);await list()
  }catch(e){if(live.current){const code=(e as Error).message;fail(code);if(mode==='receipt'&&code==='RESTOCK_ORIGINAL_NOT_FOUND')absent(true)
   if(mode==='file'&&['APPROVED_SUPPLIER_REQUIRED','RESTOCK_REVIEW_CHANGED','STOCK_BASIS_UNCONFIRMED','STOCK_ITEM_NOT_FOUND'].includes(code)){localStorage.removeItem(keySlot);pending(null);review(null);if(exact)await detail(exact.row);fail(code)}}}
  finally{lock.current=false;if(live.current)pause(false)}
 }
 const btn='min-h-11 max-w-full rounded-lg border px-3 py-2 text-start disabled:opacity-50',field='min-h-11 min-w-0 max-w-full rounded-lg border bg-background p-2'
 const filterNames:Record<string,[string,string]>={all:['All SKUs','সব SKU'],public:['Public listings','প্রকাশিত পণ্য'],unpublished:['Unpublished listings','অপ্রকাশিত পণ্য'],low:['Low stock','কম মজুত'],out:['Out of stock','স্টক শেষ']}
 return <main data-owned-stock className="mx-auto max-w-5xl space-y-4 p-3 pb-24 [overflow-wrap:anywhere] sm:p-6">
  <header className="flex flex-wrap items-center gap-3"><button type="button" className={btn} onClick={goBack}>{t('Back','ফিরে যান')}</button><h1 className="text-xl font-bold">{t('Stock management','স্টক পরিচালনা')}</h1></header>
  {key&&<section className="space-y-2 rounded-lg border p-3"><p>{t('An earlier restock is unconfirmed. Check its original without changing stock.','আগের পুনঃভর্তি নিশ্চিত নয়। মজুত না বদলে মূল রেকর্ড দেখুন।')}</p><button data-read-restock-original type="button" className={btn} disabled={busy} onClick={()=>void act('receipt')}>{t('Read original restock','পুনঃভর্তির মূল রেকর্ড দেখুন')}</button>{missing&&<button type="button" className={btn} onClick={()=>{localStorage.removeItem(keySlot);pending(null);absent(false);void list()}}>{t('No original found; review current stock','মূল রেকর্ড নেই; বর্তমান মজুত দেখুন')}</button>}</section>}
  {old&&<p>{t('Check the previous stock operation in existing inventory tools before starting another.','নতুন কিছু করার আগে আগের কাজটি পূর্বের স্টক সরঞ্জামে যাচাই করুন।')}</p>}
  {receipt&&<div data-restock-original={receipt.productId} className="rounded-lg border p-3"><strong>{t('Original restock','মূল পুনঃভর্তি')}</strong><p>{receipt.productName}: {n(receipt.before)} → {n(receipt.after)}</p><p>{receipt.reason} · {when(receipt.recordedAt)}</p></div>}
  <form onSubmit={e=>{e.preventDefault();reset();apply(query.trim())}} className="flex flex-wrap gap-2"><input data-stock-query className={field} value={query} onChange={e=>search(e.target.value)} aria-label={t('Search by product or exact option SKU','পণ্য বা নির্দিষ্ট SKU দিয়ে খুঁজুন')}/><button type="submit" className={btn}>{t('Search','খুঁজুন')}</button><select data-stock-filter className={field} value={state} onChange={e=>{reset();filter(e.target.value)}}>{Object.entries(filterNames).map(([k,name])=><option key={k} value={k}>{name[bn?1:0]}</option>)}</select></form>
  {total!==null&&<p data-stock-total={total}>{t('Matching sellable identities','মিলেছে এমন পণ্য বা বিকল্প')}: {n(total)}</p>}
  <div className="grid gap-2 sm:grid-cols-2">{rows.map(r=><button type="button" key={identity(r)} data-stock-product={r.productId} data-stock-option={r.variantId??''} disabled={busy||!!key} className={btn} onClick={()=>void detail(r)}><strong>{r.productName}</strong>{r.variantValue&&' · '+r.variantValue}<br/>{r.variantSku??r.productSku??t('No SKU recorded','SKU নথিভুক্ত নেই')} · {n(r.catalogQuantity)}</button>)}</div>
  {next&&<button className={btn} type="button" disabled={busy} onClick={()=>void list(next)}>{t('More stock items','আরও পণ্য')}</button>}
  {exact&&<section data-exact-stock={exact.row.productId} className="space-y-3 rounded-xl border bg-background p-3"><h2 className="font-bold">{exact.row.productName} {exact.row.variantValue&&' · '+exact.row.variantValue}</h2><p>{t('Catalog quantity','ক্যাটালগে মজুত')}: {n(exact.row.catalogQuantity)} · {n(exact.row.bundleSize??1)} {exact.row.unit} / {t('purchase unit','ক্রয় একক')}</p>
   <p>{t('Low-stock threshold','কম মজুতের সীমা')}: {n(exact.row.threshold)} ({exact.row.thresholdSource==='seller_setting'?t('seller setting','দোকানের সীমা'):t('platform default','প্ল্যাটফর্মের সীমা')})</p><p>{t('Reserved quantity and physical on-hand are not independently recorded.','সংরক্ষিত ও গুদামে বাস্তব মোট পরিমাণ আলাদাভাবে নথিভুক্ত নেই।')}</p>
   <h3 className="font-semibold">{t('Warehouse counts','গুদামভিত্তিক মজুত')}</h3><p>{exact.warehouse.status==='current'?t('Reconciled with current catalog stock','বর্তমান ক্যাটালগ মজুতের সঙ্গে মিলেছে'):t('No current reconciliation; previous counts are not current stock.','বর্তমান মিলন নেই। আগের হিসাব বর্তমান মজুত নয়।')}</p>{exact.warehouse.locations.map(l=><p key={l.warehouseId}>{l.name}: {n(l.currentQuantity)}{l.currentQuantity===null&&l.lastRecordedQuantity!==null&&' · '+t('previous','আগের')+' '+n(l.lastRecordedQuantity)}</p>)}
   <h3 className="font-semibold">{t('Restock exact SKU','নির্দিষ্ট পণ্য পুনঃভর্তি')}</h3>
   {!key&&!old&&!preview&&<div className="grid gap-2"><label>{t('Quantity to add','যোগ করার পরিমাণ')}<input data-restock-quantity className={'block w-full '+field} value={qty} inputMode="decimal" onChange={e=>quantity(e.target.value)}/></label><label>{t('Reason for actual adjustment','প্রকৃত পরিবর্তনের কারণ')}<input data-restock-reason className={'block w-full '+field} maxLength={300} value={memo} onChange={e=>reason(e.target.value)}/></label><button data-preview-restock type="button" className={btn} disabled={busy||exact.row.catalogQuantity===null||!qty.trim()||memo.trim().length<3} onClick={()=>void act('review')}>{t('Review restock','পুনঃভর্তি পর্যালোচনা করুন')}</button></div>}
   {preview&&!key&&<div data-restock-review className="space-y-2 rounded-lg border p-2"><strong>{t('Review this adjustment','এই পরিবর্তন পর্যালোচনা করুন')}</strong><p>{n(preview.before)} → {n(preview.after)} · {preview.reason}</p><p>{t('No warehouse allocation or order will be created.','গুদাম বরাদ্দ বা অর্ডার তৈরি হবে না।')}</p><button data-file-restock type="button" className={btn} disabled={busy} onClick={()=>void act('file')}>{t('Confirm restock','পুনঃভর্তি নিশ্চিত করুন')}</button><button data-cancel-restock type="button" className={btn} disabled={busy} onClick={()=>review(null)}>{t('Back to draft','খসড়ায় ফিরুন')}</button></div>}
   <h3 className="font-semibold">{t('Recorded adjustments for this SKU','এই SKU-এর নথিভুক্ত পরিবর্তন')}</h3>{logs.map(x=><p key={x.id+':'+x.line}>{when(x.at)} · {n(x.before)} → {n(x.after)} · {x.reason??t('Reason not recorded','কারণ নথিভুক্ত নেই')}</p>)}{hNext&&<button type="button" className={btn} onClick={()=>void getLines(exact.row,epoch.current,hNext).catch(e=>fail(e.message))}>{t('Older adjustments','আগের পরিবর্তন')}</button>}
  </section>}
  {err&&<p role="alert">{err}</p>}<footer className="flex flex-wrap gap-2">{onLegacy&&<button type="button" className={btn} onClick={onLegacy}>{t('Existing adjustments and alert settings','আগের পরিবর্তন ও সতর্কতা সেটিংস')}</button>}<button type="button" className={btn} onClick={()=>navigate('inventory-warehouse-locations')}>{t('Manage warehouse declarations','গুদামের হিসাব পরিচালনা')}</button></footer>
 </main>
}
