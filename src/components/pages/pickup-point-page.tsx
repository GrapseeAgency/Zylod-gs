'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {readShipment,ShipmentHttpError,useShipmentWords} from '@/components/shared/shipment-session-frame'
import {PointDetail,pointTerms,pointValid,type Point} from '@/components/collection/point-details'
import {ShipmentCollection} from '@/components/collection/shipment-collection'
import {SupplierPointEditor} from '@/components/collection/supplier-point-editor'
type Page={enabled:boolean;items:Point[];nextCursor:string|null;source:'explicit_supplier_publication';reservationAvailable:false}
export function PickupPointPage({pageParams}:{pageParams?:Record<string,string>}={}){
 const stored=useNavigationStore(s=>s.pageParams),p=pageParams??stored,actor=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token),manage=p.view==='manage'
 if(p.orderId&&p.subOrderId)return <ShipmentCollection order={p.orderId} sub={p.subOrderId}/>
 return <Directory key={JSON.stringify([manage,p.supplierId,actor,token])} manage={manage} supplier={p.supplierId??''}/>
}
function Directory({manage,supplier}:{manage:boolean;supplier:string}){
 const {w,language}=useShipmentWords(),nav=useNavigationStore(s=>s.navigate),back=useNavigationStore(s=>s.goBack),auth=useAuthStore(s=>s.user),[owner,setOwner]=useState(''),[account,scope]=useState(manage?0:200),[session,retrySession]=useState(0)
 useEffect(()=>{if(!manage)return;let live=true;scope(0);setOwner('');readShipment<{id:string;userType:string}>('/api/profile/me').then(v=>{if(live){if(v.id&&(!auth?.id||auth.id===v.id)&&v.userType==='supplier'){setOwner(v.id);scope(200)}else scope(403)}}).catch(e=>{if(live)scope(e instanceof ShipmentHttpError?e.status:503)});return()=>{live=false}},[manage,auth?.id,session])
 const [draft,setDraft]=useState(''),[district,setDistrict]=useState(''),[filter,applied]=useState({q:'',district:''}),[version,refresh]=useState(0),[data,setData]=useState<Page|null>(null),[status,setStatus]=useState(0),[more,loadingMore]=useState(false),[pageErr,moreFailed]=useState(false),seq=useRef(0)
 const [editor,edit]=useState<Point|'new'|null>(null),[pendingRef,setPendingRef]=useState(false)
 const base=manage?'/api/supplier/pickup-points':'/api/pickup-points',url=useCallback((cursor?:string)=>base+'?'+new URLSearchParams({limit:'12',...filter.q&&{q:filter.q},...filter.district&&{district:filter.district},...supplier&&!manage&&{supplierId:supplier},...cursor&&{cursor}}),[base,filter,manage,supplier])
 const read=useCallback(async(cursor?:string)=>{const n=++seq.current;if(cursor){loadingMore(true);moreFailed(false)}else{setData(null);setStatus(0);loadingMore(false);moreFailed(false)}
  try{const v=await readShipment<Page>(url(cursor));if(v.source!=='explicit_supplier_publication'||v.reservationAvailable!==false||!Array.isArray(v.items)||v.items.some(p=>!pointValid(p)))throw Error()
   if(seq.current===n){setStatus(200);setData(a=>cursor&&a?{...v,items:[...new Map([...a.items,...v.items].map(it=>[it.id,it])).values()]}:v)}}
  catch(e){if(seq.current===n){if(cursor)moreFailed(true);else setStatus(e instanceof ShipmentHttpError?e.status:503)}}finally{if(seq.current===n)loadingMore(false)}
 },[url])
 useEffect(()=>{if(account===200)void read();return()=>{seq.current++}},[account,version,read])
 useEffect(()=>{if(manage&&owner){try{setPendingRef(!!localStorage.getItem('zylod.pickup-publication.v1:'+owner))}catch{}}},[manage,owner,version])
 const done=()=>{edit(null);setPendingRef(false);refresh(v=>v+1)}
 const editOk=manage&&owner&&(editor||pendingRef)
 return <main lang={language} className="mx-auto w-full min-w-0 max-w-3xl space-y-4 px-4 py-5 pb-24">
 <Button variant="ghost" onClick={back}>{w('Back','ফিরে যান')}</Button><header className="space-y-2"><h1 className="text-2xl font-semibold">{manage?w('Manage collection points','সংগ্রহ কেন্দ্র পরিচালনা'):w('Supplier collection points','সরবরাহকারীর সংগ্রহ কেন্দ্র')}</h1>
 <p>{w('Only locations suppliers explicitly publish for collection appear here. A public listing is not permission to collect an order.','শুধু সংগ্রহের জন্য সরবরাহকারীর প্রকাশিত স্থান এখানে দেখা যায়। প্রকাশিত ঠিকানা কোনো অর্ডার সংগ্রহের অনুমতি নয়।')}</p></header>
 {editOk?<SupplierPointEditor key={editor&&editor!=='new'?editor.id:owner} owner={owner} point={editor&&editor!=='new'?editor:undefined} done={done}/>:<>
 <nav className="flex flex-wrap gap-2">{manage?<Button variant="outline" onClick={()=>nav('pickup-point')}>{w('View public directory','প্রকাশ্য তালিকা দেখুন')}</Button>:<Button variant="outline" onClick={()=>nav('warehouse-locator')}>{w('Open ship-from warehouses','মাল পাঠানোর গুদাম দেখুন')}</Button>}{!manage&&auth?.userType==='supplier'&&<Button variant="outline" onClick={()=>nav('pickup-point',{view:'manage'})}>{w('Manage my collection points','আমার সংগ্রহ কেন্দ্র পরিচালনা')}</Button>}</nav>
 {account===0?<p role="status">{w('Checking account…','হিসাব যাচাই হচ্ছে…')}</p>:account!==200?<section role="alert"><p>{account===401?w('Sign in with your supplier account.','সরবরাহকারী হিসেবে সাইন ইন করুন।'):account===403?w('Only the supplier can manage these points.','শুধু সরবরাহকারী এই কেন্দ্র পরিচালনা করতে পারেন।'):w('Could not read your session.','সেশন পড়া যায়নি।')}</p><Button onClick={()=>account===401?nav('login'):retrySession(n=>n+1)}>{account===401?w('Sign in','সাইন ইন'):w('Retry','আবার চেষ্টা করুন')}</Button></section>:<>
 <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={e=>{e.preventDefault();applied({q:draft.trim(),district:district.trim()})}}><label>{w('Search locations','স্থান খুঁজুন')}<input className="block min-h-11 w-full rounded-md border p-2" value={draft} maxLength={100} onChange={e=>setDraft(e.target.value)}/></label><label>{w('Exact district','নির্দিষ্ট জেলা')}<input className="block min-h-11 w-full rounded-md border p-2" value={district} maxLength={80} onChange={e=>setDistrict(e.target.value)}/></label><Button className="self-end">{w('Search directory','তালিকায় খুঁজুন')}</Button></form>
 {status===0?<p role="status">{w('Loading locations…','স্থান লোড হচ্ছে…')}</p>:status!==200?<div role="alert"><p>{status===403?w('An approved active supplier profile is required.','অনুমোদিত ও সক্রিয় সরবরাহকারী প্রোফাইল প্রয়োজন।'):w('The collection directory could not be loaded.','সংগ্রহ কেন্দ্রের তালিকা লোড হয়নি।')}</p><Button onClick={()=>refresh(v=>v+1)}>{w('Retry directory','তালিকা আবার লোড করুন')}</Button></div>:data&&<>
 {!data.enabled&&<p>{w('New pickup publication and selection are not enabled.','নতুন সংগ্রহ কেন্দ্র প্রকাশ বা নির্বাচন চালু নেই।')}</p>}
 {manage&&data.enabled&&<Button onClick={()=>edit('new')}>{w('Publish a collection point','একটি সংগ্রহ কেন্দ্র প্রকাশ করুন')}</Button>}
 {!data.items.length&&<p>{w('No collection points match this directory search.','এই অনুসন্ধানে কোনো সংগ্রহ কেন্দ্র পাওয়া যায়নি।')}</p>}
 <ul className="grid gap-3 sm:grid-cols-2">{data.items.map(p=><li key={p.id} className="min-w-0 space-y-3 rounded-xl border p-4"><PointDetail terms={pointTerms(p)} supplier={p.supplier.companyName}/>{manage&&<><p>{p.published?w('Published','প্রকাশিত'):w('Unpublished','অপ্রকাশিত')}</p><Button variant="outline" onClick={()=>edit(p)}>{w('Review or edit this point','কেন্দ্র পর্যালোচনা বা সম্পাদনা')}</Button></>}</li>)}</ul>
 {pageErr&&<p role="alert">{w('More locations could not be loaded; the shown results are retained.','আরও স্থান লোড হয়নি; আগের ফল রয়েছে।')}</p>}{data.nextCursor&&<Button variant="outline" disabled={more} onClick={()=>void read(data.nextCursor!)}>{w('More locations','আরও স্থান')}</Button>}</>}
 </>}</>}</main>
}
export default PickupPointPage
