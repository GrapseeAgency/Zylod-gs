'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'
import {SavedProductFilters} from '@/components/saved/saved-product-filters'
import {CategoryNoticeChoice} from '@/components/saved/category-notice-choice'
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog'

type Kind='products'|'categories'
type Product={productId:string;name:string|null;publication:string;minimumQuote:null|{low:number;high:number;quantity:number;unit:string;currency:'BDT'};quoteState:string;requiresVariant:boolean|null}
type Row={id:string;savedAt:string;source:string;removalReview?:string;product?:Product;category?:{id:string;active:boolean;name:string|null};note?:string|null;notifyRevision?:number;notifyOnNew?:boolean}
export function PrivateFavoriteRegister({kind}:{kind:Kind}){
 const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token)
 return <Shelf key={JSON.stringify([owner,token,kind])} owner={owner??null} token={token} kind={kind}/>
}
function Shelf({owner,token,kind}:{owner:string|null;token:string|null;kind:Kind}){
 const {navigate,goBack}=useNavigationStore(),bn=useWebLocale().language==='bn',t=(en:string,b:string)=>bn?b:en
 const nf=(v:number)=>v.toLocaleString(bn?'bn-BD':'en-BD',{maximumFractionDigits:2}),money=(v:number)=>'৳'+v.toLocaleString(bn?'bn-BD':'en-BD',{minimumFractionDigits:2,maximumFractionDigits:2})
 const [rows,setRows]=useState<Row[]>([]),[next,setNext]=useState<string|null>(null),[total,setTotal]=useState<number|null>(null),[state,setState]=useState('loading')
 const [detail,setDetail]=useState<Row|null>(null),[item,select]=useState<string|null>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(''),[key,setKey]=useState(''),[receipt,setReceipt]=useState(false),[listSort,sort]=useState('recent'),[compare,choose]=useState<string[]>([])
 const [query,Q]=useState(''),[category,C]=useState<string|null>(null)
 const ctl=useRef<AbortController|null>(null),detailCtl=useRef<AbortController|null>(null),alive=useRef(true),lock=useRef(false)
 const headers=useCallback(()=>token?{Authorization:'Bearer '+token}:{} as Record<string,string>,[token]),base='/api/buyer/saved-register'
 const load=useCallback(async(after:string|null)=>{
  if(!owner)return
  ctl.current?.abort();const c=new AbortController();ctl.current=c;setState('loading')
  try{const q=new URLSearchParams({kind,limit:'20',...(query?{q:query}:{}),...(category?{categoryId:category}:{}),...(after?{after}:{})}),r=await fetch(base+'?'+q,{credentials:'include',cache:'no-store',signal:c.signal,headers:headers()}),j=await r.json()
   if(c.signal.aborted)return;if(r.status===401||r.status===403){setRows([]);setState('signin');return}
   if(!r.ok||j.data?.ownerId!==owner||j.data?.kind!==kind||!Array.isArray(j.data.rows))throw Error()
   const add=j.data.rows as Row[];setRows(old=>after?[...old,...add.filter(n=>!old.some(o=>o.id===n.id))]:add);setTotal(j.data.totalMatching);setNext(j.data.next);setState('ready')
  }catch{if(!c.signal.aborted)setState('error')}
 },[kind,owner,headers,query,category])
 useEffect(()=>{alive.current=true;void load(null);return()=>{alive.current=false;ctl.current?.abort();detailCtl.current?.abort()}},[load])
 const pending='zylod:pending-shelf-removal:'+JSON.stringify([owner,kind])
 useEffect(()=>{try{const old=JSON.parse(sessionStorage.getItem(pending)||'null');if(typeof old?.id==='string'&&old.id.length>0&&old.id.length<=190&&typeof old?.key==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(old.key)){select(old.id);setKey(old.key);setFailed('unconfirmed')}}catch{/* No resumable selection. */}},[pending])
 const storage=(id:string)=>'zylod:shelf-remove:'+JSON.stringify([owner,kind,id])
 async function open(id:string){
  detailCtl.current?.abort();const c=new AbortController();detailCtl.current=c;select(id);setDetail(null);setFailed('');setReceipt(false);let held='';try{held=sessionStorage.getItem(storage(id))||''}catch{/* Attempt writes remain blocked if a key cannot be saved. */}setKey(held)
  try{const r=await fetch(base+'?'+new URLSearchParams({kind,itemId:id}),{credentials:'include',cache:'no-store',signal:c.signal,headers:headers()}),j=await r.json()
   if(c.signal.aborted)return;if(r.status===404){setFailed('removed');return}if(!r.ok||j.data?.row?.id!==id||j.data?.ownerId!==owner||j.data?.kind!==kind)throw Error();setDetail(j.data.row)
  }catch{if(!c.signal.aborted)setFailed('read')}
 }
 async function finish(id:string){
  try{sessionStorage.removeItem(storage(id));sessionStorage.removeItem(pending)}catch{/* Receipt is verified. */}
  setKey('');setFailed('');setReceipt(true);setDetail(null);setRows(rs=>rs.filter(row=>row.id!==id));choose([]);await load(null)
 }
 async function remove(recover:boolean){
  if(lock.current||!item||!owner||(!recover&&!detail?.removalReview)||(recover&&!key))return
  const id=item,k=recover?key:crypto.randomUUID();lock.current=true;setBusy(true);setFailed('')
  try{if(!recover){try{sessionStorage.setItem(storage(id),k);sessionStorage.setItem(pending,JSON.stringify({id,key:k}));if(sessionStorage.getItem(storage(id))!==k||JSON.parse(sessionStorage.getItem(pending)||"null")?.key!==k)throw Error()}catch{setFailed('storage');return}setKey(k)}
   const h={...headers(),'Idempotency-Key':k,...(recover?{}:{'Content-Type':'application/json'})}
   const r=await fetch(base+'/remove'+(recover?'?'+new URLSearchParams({kind,itemId:id}):''),{credentials:'include',method:recover?'GET':'POST',headers:h,...(recover?{}:{body:JSON.stringify({ownerId:owner,kind,itemId:id,review:detail!.removalReview})})}),j=await r.json()
   if(!alive.current)return
   if(!recover && (r.status===409||r.status===404)){sessionStorage.removeItem(storage(id));sessionStorage.removeItem(pending);setKey('');setDetail(null);setFailed('changed');return}
   if(recover&&r.status===404){setFailed('no-original');return}
   if(!r.ok||j.data?.ownerId!==owner||j.data?.itemId!==id||j.data?.kind!==kind||j.data?.source!=='buyer_saved_record_removed')throw Error()
   await finish(id)
  }catch{if(alive.current)setFailed('unconfirmed')}finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 const live=(r:Row)=>kind==='products'?r.product?.publication==='published':r.category?.active
 const name=(r:Row)=>r.product?.name||r.category?.name||(r.product?.publication==='not_approved'?t('Listing not approved','পণ্য অনুমোদিত নয়'):t('No longer published','আর প্রকাশিত নেই'))
 const quote=(r:Row)=>{const q=r.product?.minimumQuote;if(!q)return t('No current BDT quote','বর্তমান টাকার দর নেই');return (q.low===q.high?money(q.low):money(q.low)+'–'+money(q.high))+' · '+t('MOQ ','ন্যূনতম ')+nf(q.quantity)+' × '+q.unit}
 const actions=(r:Row)=>{if(!live(r))return;const p=r.product;if(p)navigate('product-detail',{productId:p.productId});else if(r.category)navigate('category-products',{categoryId:r.category.id})}
 const close=()=>{if(lock.current||(key&&!receipt))return;detailCtl.current?.abort();select(null);setDetail(null)}
 const sorted=listSort==='price'?[...rows].sort((a,b)=>(a.product?.minimumQuote?.low??Infinity)-(b.product?.minimumQuote?.low??Infinity)):rows
 return <main className="mx-auto max-w-3xl space-y-4 px-4 py-5" data-favorite-register={kind}><Button variant="ghost" onClick={goBack}>{t('Back','ফিরে যান')}</Button>
 <h1 className="text-2xl font-bold">{kind==='products'?t('Favorite products','প্রিয় পণ্য'):t('Followed categories','প্রিয় ক্যাটাগরি')}</h1>
 <nav className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>navigate('favorite-products')}>{t('Products','পণ্য')}</Button><Button variant="outline" onClick={()=>navigate('favorite-suppliers')}>{t('Suppliers','সরবরাহকারী')}</Button><Button variant="outline" onClick={()=>navigate('favorite-categories')}>{t('Categories','ক্যাটাগরি')}</Button></nav>
 {!owner||state==='signin'?<Button onClick={()=>navigate('login')}>{t('Sign in to see your own saves','আপনার তালিকা দেখতে সাইন ইন করুন')}</Button>:<>
 {kind==='products'&&<SavedProductFilters owner={owner} token={token} query={query} category={category} onApply={(q,id)=>{if(q===query&&id===category)return;ctl.current?.abort();setRows([]);setTotal(null);setNext(null);choose([]);Q(q);C(id)}}/>}
 <p data-filter-total={total??''}>{t('Only selections you saved. These are not purchases.','শুধু আপনার সংরক্ষিত পছন্দ। এগুলো কেনাকাটার রেকর্ড নয়।')}{total!==null&&' · '+nf(total)}</p>
 {kind==='products'&&<div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>sort(listSort==='recent'?'price':'recent')}>{listSort==='recent'?t('Sort loaded BDT quotes by price','লোড করা টাকার দর অনুযায়ী সাজান'):t('Newest first','সাম্প্রতিক আগে')}</Button><Button variant="outline" onClick={()=>navigate('bulk-add-to-cart')}>{t('Review quantities and options','পরিমাণ ও বিকল্প পর্যালোচনা')}</Button>{compare.length>=2&&<Button onClick={()=>navigate('compare',{productIds:compare.join(',')})}>{t('Compare selected','নির্বাচিত পণ্য তুলনা করুন')}</Button>}</div>}
 {sorted.map(r=><article key={r.id} data-favorite-row={r.id} className="rounded-xl border p-3"><h2 className="break-words font-semibold">{name(r)}</h2>{kind==='products'&&<p>{quote(r)}</p>}
 <div className="mt-2 flex flex-wrap gap-2"><Button variant="outline" disabled={!live(r)} onClick={()=>actions(r)}>{kind==='products'?t('Review product','পণ্য দেখুন'):t('Open category','ক্যাটাগরি খুলুন')}</Button><Button variant="outline" data-shelf-review onClick={()=>void open(r.id)} disabled={busy}>{t('Review saved record','সংরক্ষিত রেকর্ড দেখুন')}</Button>
 {r.product&&live(r)&&<label className="flex min-h-11 items-center gap-1"><input type="checkbox" checked={compare.includes(r.product.productId)} disabled={compare.length>=4&&!compare.includes(r.product.productId)} onChange={e=>choose(ids=>e.target.checked?[...ids,r.product!.productId]:ids.filter(id=>id!==r.product!.productId))}/>{t('Compare','তুলনা')}</label>}</div></article>)}
 {state==='ready'&&!rows.length&&<p>{t('Nothing saved here.','এখানে কিছু সংরক্ষিত নেই।')}</p>}
 {state==='error'&&<p role="alert">{t('Could not load these records.','এই রেকর্ডগুলো লোড করা যায়নি।')}</p>}
 {state==='loading'?<p role="status">{t('Loading…','লোড হচ্ছে…')}</p>:(next||state==='error')&&<Button data-shelf-more onClick={()=>void load(next)}>{state==='error'?t('Retry','আবার চেষ্টা করুন'):t('Load more','আরও দেখুন')}</Button>}
 {item&&<Dialog open onOpenChange={v=>{if(!v)close()}}><DialogContent data-shelf-detail className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>{t('Selected saved record','নির্বাচিত সংরক্ষিত রেকর্ড')}</DialogTitle><DialogDescription>{t('Your private register','আপনার ব্যক্তিগত তালিকা')}</DialogDescription></DialogHeader>
 {receipt?<p role="status">{t('Removal recorded. Your cart and orders did not change.','সরানো হয়েছে। কার্ট বা অর্ডারের পরিবর্তন হয়নি।')}</p>:detail?<><strong>{name(detail)}</strong>{owner&&detail.category&&typeof detail.notifyOnNew==='boolean'&&typeof detail.notifyRevision==='number'&&<CategoryNoticeChoice key={JSON.stringify([detail.id,detail.notifyRevision])} owner={owner} token={token} itemId={detail.id} categoryId={detail.category.id} active={detail.category.active} enabled={detail.notifyOnNew} revision={detail.notifyRevision} refresh={()=>void open(detail.id)}/>}{detail.note&&<p className="break-words">{detail.note}</p>}<p>{t('Remove only this saved record? The product, cart and orders are not deleted.','শুধু এই সংরক্ষিত রেকর্ড সরাবেন? পণ্য, কার্ট বা অর্ডার মোছা হবে না।')}</p>{!key&&<Button data-shelf-remove disabled={busy} onClick={()=>void remove(false)}>{t('Confirm removal','সরানো নিশ্চিত করুন')}</Button>}</>:!failed&&<p>{t('Checking the selected record…','নির্বাচিত রেকর্ড দেখা হচ্ছে…')}</p>}
 {failed&&<p role="alert">{failed==='removed'||failed==='changed'?t('This saved record changed or is gone. No replacement was selected.','রেকর্ডটি বদলেছে বা আর নেই। অন্য রেকর্ড বেছে নেওয়া হয়নি।'):failed==='no-original'?t('No original removal is recorded for this key. Nothing was resubmitted.','এই কী দিয়ে সরানোর মূল রসিদ এখনো নেই। আবার জমা দেওয়া হয়নি।'):t('Could not confirm this action.','এই কাজটি নিশ্চিত করা যায়নি।')}</p>}
 {key&&!receipt&&<Button variant="outline" data-shelf-recover disabled={busy} onClick={()=>void remove(true)}>{t('Check original removal','সরানোর মূল রসিদ দেখুন')}</Button>}
 {failed==='no-original'&&key&&<Button variant="outline" disabled={busy} onClick={()=>{try{sessionStorage.removeItem(storage(item));sessionStorage.removeItem(pending)}catch{return}setKey('');void open(item)}}>{t('Start a fresh review','নতুন করে পর্যালোচনা করুন')}</Button>}
 {failed&&!key&&<Button variant="outline" disabled={busy} onClick={()=>void open(item)}>{t('Read this record again','এই রেকর্ড আবার দেখুন')}</Button>}
 <Button data-shelf-close variant="outline" disabled={busy||Boolean(key&&!receipt)} onClick={close}>{t('Close','বন্ধ করুন')}</Button></DialogContent></Dialog>}
 </>}</main>
}
