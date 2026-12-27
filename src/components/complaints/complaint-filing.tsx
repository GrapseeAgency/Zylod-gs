'use client'
import React,{useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {PageLoader} from '@/components/ui/page-loader'
import {AccountGate} from '@/components/shared/account-gate'
import {BuyerOrderPicker} from '@/components/orders/buyer-order-picker'
import {useSupportFilingDraft} from '@/components/support/use-support-filing-draft'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {Scale,ArrowLeft} from 'lucide-react'
const categories=[['order_issue','Order issue'],['product_quality','Product quality'],['delivery','Delivery'],['payment','Payment'],['seller_behavior','Seller behavior'],['other','Other']] as const
const commercial=new Set(['order_issue','product_quality','delivery'])
type Payload={category:string;title:string;description:string;orderId?:string;subOrderId?:string}
type Receipt={id:string;orderId:string|null;subOrderId:string|null;category:string;status:string;createdAt:string}
type Result={id:string;orderId:string|null;subOrderId:string|null;status:string;resolutionNote?:string|null;remedy?:{kind:string}|null}
type Shipment={id:string;orderId:string;status:string;supplier?:{companyName?:string|null}|null}
const validText=(s:unknown,min:number,max:number):s is string=>typeof s==='string'&&s.trim()===s&&s.length>=min&&s.length<=max
function readPrepared(value:string):Payload|null{
 try{
  const p=JSON.parse(value)
  if(!commercial.has(p?.category)||!validText(p.title,3,120)||!validText(p.description,10,5000)||!validText(p.orderId,1,255)||p.subOrderId!==undefined&&!validText(p.subOrderId,1,255))return null
  return {category:p.category,title:p.title,description:p.description,orderId:p.orderId,...(p.subOrderId?{subOrderId:p.subOrderId}:{})}
 }catch{return null}
}
function ComplaintShipmentPicker({owner,orderId,value,onChange,onValidity,disabled}:{owner:string;orderId:string;value:string;onChange:(id:string,label:string)=>void;onValidity:(valid:boolean)=>void;disabled:boolean}){
 const {t}=useWebLocale(),[state,setState]=useState<{key:string;rows:Shipment[];error:string;loading:boolean}>({key:'',rows:[],error:'',loading:!!orderId}),[retry,setRetry]=useState(0)
 const key=JSON.stringify([owner,orderId]),current=state.key===key?state:{key,rows:[],error:'',loading:!!orderId}
 const rows=current.rows,selected=rows.find(r=>r.id===value)
 useEffect(()=>{
  if(!orderId||!owner){setState({key,rows:[],error:'',loading:false});return}
  const c=new AbortController();setState({key,rows:[],error:'',loading:true})
  fetch('/api/orders/'+encodeURIComponent(orderId),{credentials:'include',cache:'no-store',signal:c.signal}).then(async r=>{
   const j=await r.json().catch(()=>null)
   if(c.signal.aborted)return
   if(!r.ok||!j?.success||j.data?.id!==orderId||!Array.isArray(j.data.subOrders))throw Error(j?.error||'Shipment references could not be verified.')
   setState({key,rows:j.data.subOrders.filter((s:Shipment)=>s.id&&s.orderId===orderId),error:'',loading:false})
  }).catch(e=>{if(!c.signal.aborted)setState({key,rows:[],error:e instanceof Error?e.message:'Shipment references could not be verified.',loading:false})})
  return()=>c.abort()
 },[key,owner,orderId,retry])
 useEffect(()=>{onValidity(!value||!!selected)},[value,selected,onValidity])
 if(!orderId)return null
 return <fieldset className="rounded-xl border bg-card p-3 space-y-2 min-w-0" disabled={disabled}><legend className="px-1 text-sm font-semibold">{t('Specific shipment (optional)')}</legend>
   <p className="text-xs text-muted-foreground">{t('Choose the actual shipment only if the issue is about that shipment. Otherwise the complaint relates to the order as a whole.')}</p>
   {current.loading&&<p role="status" className="text-sm">{t('Verifying shipment references…')}</p>}
   {current.error&&<div role="alert" className="text-sm text-destructive space-y-2"><p>{t(current.error)}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>setRetry(x=>x+1)}>{t('Retry')}</Button></div>}
   <label className="block text-sm">{t('Choose specific shipment')}<select id="complaint-shipment" value={selected?.id??''} onChange={e=>{const r=rows.find(s=>s.id===e.target.value);onChange(r?.id??'',r?.supplier?.companyName??'')}} className="w-full min-h-11 rounded-lg border bg-background mt-1 px-2" disabled={current.loading||!!current.error}><option value="">{t('No specific shipment attached')}</option>{rows.map(r=><option key={r.id} value={r.id}>{r.supplier?.companyName||t('Shipment')} — {t(r.status)} — {r.id}</option>)}</select></label>
   {selected&&<p className="text-xs break-all" data-complaint-shipment={selected.id}>{t('Shipment reference')}: {selected.id}</p>}
   {value&&!selected&&!current.loading&&<p role="alert" className="text-sm text-destructive">{t('Selected shipment is not verified for this order.')}</p>}
   {value&&<Button type="button" variant="outline" className="min-h-11" onClick={()=>onChange('','')}>{t('Remove shipment attachment')}</Button>}
 </fieldset>
}
export function ComplaintFilingPage({orderId='',subOrderId=''}:{orderId?:string;subOrderId?:string}){
 const actor=useAuthStore(s=>s.user?.id)
 return <ComplaintFiling key={JSON.stringify([actor,orderId,subOrderId])} initialOrder={orderId} initialShipment={subOrderId}/>
}
function ComplaintFiling({initialOrder,initialShipment}:{initialOrder:string;initialShipment:string}){
 const {t}=useWebLocale(),{navigate,goBack}=useNavigationStore(),{user,isAuthenticated}=useAuthStore()
 const filing=useSupportFilingDraft(isAuthenticated&&user?.userType==='buyer'?user.id:null,'buyer','commercial-complaint:'+initialOrder+':'+initialShipment,{category:initialOrder?'order_issue':'',priority:'medium',subject:'',description:'',relatedOrderId:initialOrder,relatedShipmentId:initialShipment,relatedShipmentLabel:''})
 const {form,setForm}=filing
 const [verifiedOrder,setVerifiedOrder]=useState(''),[verifiedShipment,setVerifiedShipment]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState('')
 const [unkeyedUnknown,setUnkeyedUnknown]=useState(false),running=useRef(false)
 const [outcome,setOutcome]=useState<{data:Result;receipt:Receipt|null;replayed:boolean}|null>(null)
 const prepared=filing.preparedIntent?readPrepared(filing.preparedIntent):null
 const orderValid=!form.relatedOrderId||verifiedOrder===form.relatedOrderId
 const shipmentValid=!form.relatedShipmentId||verifiedShipment===form.relatedShipmentId
 const orderValidity=useCallback((v:boolean)=>setVerifiedOrder(v?form.relatedOrderId:''),[form.relatedOrderId])
 const shipmentValidity=useCallback((v:boolean)=>setVerifiedShipment(v?form.relatedShipmentId??'':''),[form.relatedShipmentId])
 async function send(payload:Payload){
  if(running.current||!filing.ready)return
  const keyed=!!payload.orderId&&commercial.has(payload.category)
  const key=keyed?filing.prepare(payload):null
  if(keyed&&!key)return
  running.current=true;setBusy(true);setError('');setConflict('')
  try{
   const r=await fetch('/api/complaints',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(payload)})
   const j=await r.json().catch(()=>null)
   if(!filing.isCurrent())return
   if(r.ok&&j?.success&&typeof j.data?.id==='string'){
    if(keyed&&(!j.filingReceipt||j.filingReceipt.id!==j.data.id||j.filingReceipt.orderId!==payload.orderId||(j.filingReceipt.subOrderId??null)!==(payload.subOrderId??null))){setError(t('Could not verify the complaint receipt. Recover the exact earlier request.'));return}
    setOutcome({data:j.data,receipt:j.filingReceipt??null,replayed:j.replayed===true});filing.clear();setUnkeyedUnknown(false);return
   }
   if(r.status===409&&j?.existingComplaintId)setConflict(j.existingComplaintId)
   setError(j?.error||t('Could not verify the complaint response.'))
   if(!keyed&&(!j||r.status>=500))setUnkeyedUnknown(true)
   // An explicit validation rejection before any keyed mutation may be
   // corrected only by the user's explicit new-intent action below.
  }catch{
   if(filing.isCurrent()){setError(t(keyed?'Could not verify the complaint receipt. Recover the exact earlier request.':'The response was interrupted. Check your recorded complaints before filing again.'));if(!keyed)setUnkeyedUnknown(true)}
  }finally{running.current=false;if(filing.isCurrent())setBusy(false)}
 }
 function submit(e:React.FormEvent){
  e.preventDefault();if(busy||prepared||filing.preparedIntent||unkeyedUnknown)return
  setError('')
  if(!categories.some(c=>c[0]===form.category)){setError(t('Select a category.'));return}
  const title=form.subject.trim(),description=form.description.trim()
  if(!validText(title,3,120)||!validText(description,10,5000)){setError(t('Enter a title of 3–120 and a description of 10–5000 characters.'));return}
  if(!orderValid||!shipmentValid||form.relatedShipmentId&&!form.relatedOrderId){setError(t('Verify the selected order and shipment before filing.'));return}
  void send({category:form.category,title,description,...(form.relatedOrderId?{orderId:form.relatedOrderId}:{}),...(form.relatedShipmentId?{subOrderId:form.relatedShipmentId}: {})})
 }
 if(!isAuthenticated||user?.userType!=='buyer')return <AccountGate title="Sign in as a buyer to file a complaint" message="Complaints are recorded for the buyer account that files them."/>
 if(!filing.ready)return <PageLoader/>
 const heading=<div className="flex items-start gap-3"><Button variant="outline" size="icon" className="min-w-11 min-h-11" onClick={goBack} aria-label={t('Go back')}><ArrowLeft aria-hidden/></Button><div><h1 className="text-xl sm:text-2xl font-black">{t('Dispute Center')}</h1><p className="text-sm text-muted-foreground">{t('File a recorded complaint and follow its actual review status. Filing does not automatically create a refund or change an order.')}</p></div></div>
 if(outcome)return <main className="max-w-xl mx-auto p-4 space-y-4">{heading}<section className="rounded-xl border bg-card p-4 space-y-3" data-complaint-filing-receipt={outcome.data.id}><h2 className="font-semibold text-lg">{t(outcome.replayed?'Existing complaint recovered':'Complaint filed')}</h2><p className="break-all">{t('Complaint reference')}: {outcome.data.id}</p><p>{t('Current status')}: {t(outcome.data.status)}</p>{outcome.receipt&&<p className="text-xs text-muted-foreground">{t('Original filing status')}: {t(outcome.receipt.status)} · {new Date(outcome.receipt.createdAt).toLocaleString()}</p>}{outcome.data.orderId&&<p className="break-all text-sm">{t('Order reference')}: {outcome.data.orderId}</p>}{outcome.data.subOrderId&&<p className="break-all text-sm">{t('Shipment reference')}: {outcome.data.subOrderId}</p>}{outcome.data.resolutionNote&&<p className="break-words text-sm">{outcome.data.resolutionNote}</p>}{outcome.data.remedy?.kind==='review_only'&&<p className="text-sm">{t('Review decision recorded; no financial transfer linked.')}</p>}<Button className="w-full min-h-11" onClick={()=>navigate('buyer-complaints',{complaintId:outcome.data.id})}>{t('View recorded complaint')}</Button><Button variant="outline" className="w-full min-h-11" onClick={()=>{setOutcome(null);setError('')}}>{t('File another complaint')}</Button></section></main>
 return <main className="max-w-2xl mx-auto p-4 pb-24 sm:py-6 space-y-4">
  {heading}<Button variant="outline" className="min-h-11" onClick={()=>navigate('buyer-complaints',{})}><Scale className="w-4 h-4 mr-2"/>{t('View recorded complaints')}</Button>
  <form className="rounded-2xl border bg-card p-4 space-y-4" onSubmit={submit}>
   {filing.preparedIntent?<section className="rounded-xl border border-primary/30 bg-muted/40 p-3 space-y-3" data-complaint-recovery>
    <h2 className="font-semibold">{t('Earlier filing response not confirmed')}</h2>
    {prepared?<><p className="text-sm">{t('Recover the exact previously submitted complaint. This does not create another complaint if already recorded.')}</p><p className="text-sm break-words font-medium">{prepared.title}</p><p className="text-sm break-words whitespace-pre-wrap">{prepared.description}</p><p className="text-xs break-all">{t('Order reference')}: {prepared.orderId}</p>{prepared.subOrderId&&<p className="text-xs break-all">{t('Shipment reference')}: {prepared.subOrderId}</p>}<Button type="button" className="w-full min-h-11 whitespace-normal h-auto" disabled={busy} onClick={()=>void send(prepared)}>{t(busy?'Verifying…':'Recover exact earlier filing')}</Button></>:<p role="alert" className="text-destructive text-sm">{t('Saved filing details cannot be verified. Check your recorded complaints before starting a new filing.')}</p>}
    <p className="text-xs text-muted-foreground">{t('Only start a separate complaint deliberately. The earlier complaint may already exist.')}</p><Button type="button" variant="outline" className="min-h-11 h-auto whitespace-normal" disabled={busy} onClick={()=>{filing.discardPrepared();setError('');setConflict('')}}>{t('Start a separate complaint instead')}</Button>
   </section>:<>
    <h2 className="font-semibold">{t('File a complaint')}</h2>
    <label className="block text-sm space-y-1 font-medium">{t('Category')}<select id="complaint-category" value={form.category} onChange={e=>setForm(old=>({...old,category:e.target.value}))} className="w-full min-h-11 rounded-lg border bg-background px-2" disabled={busy||unkeyedUnknown}><option value="">{t('Select a category')}</option>{categories.map(([v,l])=><option key={v} value={v}>{t(l)}</option>)}</select></label>
    <BuyerOrderPicker value={form.relatedOrderId} onChange={id=>{setVerifiedOrder('');setVerifiedShipment('');setForm(old=>({...old,relatedOrderId:id,relatedShipmentId:'',relatedShipmentLabel:''}))}} onValidityChange={orderValidity} disabled={busy||unkeyedUnknown}/>
    <ComplaintShipmentPicker owner={user.id} orderId={form.relatedOrderId} value={form.relatedShipmentId??''} onChange={(id,label)=>{setVerifiedShipment('');setForm(old=>({...old,relatedShipmentId:id,relatedShipmentLabel:label}))}} onValidity={shipmentValidity} disabled={busy||unkeyedUnknown}/>
    <label className="block text-sm font-medium space-y-1" htmlFor="complaint-title">{t('Title')}</label><Input id="complaint-title" value={form.subject} maxLength={120} disabled={busy||unkeyedUnknown} onChange={e=>setForm(old=>({...old,subject:e.target.value}))} className="min-h-11"/>
    <label className="block text-sm font-medium space-y-1" htmlFor="complaint-description">{t('Description')}</label><Textarea id="complaint-description" rows={5} maxLength={5000} disabled={busy||unkeyedUnknown} value={form.description} onChange={e=>setForm(old=>({...old,description:e.target.value}))}/>
    {unkeyedUnknown?<section role="alert" className="text-sm space-y-2"><p>{t('The response was interrupted. Check your recorded complaints before filing again.')}</p><Button variant="outline" type="button" className="min-h-11" onClick={()=>navigate('buyer-complaints',{})}>{t('View recorded complaints')}</Button><Button variant="outline" type="button" className="min-h-11" onClick={()=>setUnkeyedUnknown(false)}>{t('Start a separate complaint instead')}</Button></section>:<Button type="submit" disabled={busy||!orderValid||!shipmentValid} className="w-full min-h-11">{t(busy?'Filing…':'File complaint')}</Button>}
   </>}
   {filing.storageError&&<p role="alert" className="text-sm text-destructive">{t('Local draft storage is unavailable. Keep this page open to avoid losing changes.')}</p>}
   {error&&<div role="alert" className="rounded-xl border p-3 text-sm text-destructive space-y-2 break-words"><p>{error}</p>{conflict&&<Button variant="outline" type="button" onClick={()=>navigate('buyer-complaints',{complaintId:conflict})} className="min-h-11">{t('View recorded complaint')}</Button>}</div>}
  </form>
 </main>
}
