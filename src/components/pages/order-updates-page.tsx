'use client'
import {useEffect,useState} from 'react'
import {AccountGate} from '@/components/shared/account-gate'
import {Button} from '@/components/ui/button'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'

const labels:Record<string,string>={all:'All notices',processing:'Processing',pending:'Pending',confirmed:'Confirmed',packed:'Packed',shipped:'Shipped',delivered:'Delivered',cancelled:'Cancelled',returned:'Returned',partial:'Partial fulfillment'}
type Purchase={orderId:string;orderNumber:string|null;totalAmount:number|null;status:string|null;statusEvidence:'unknown'|'linked_shipment'|'order_shipments';shipmentId:string|null;shipmentCount:number;shipmentSummary:{status:string;count:number}[];supplierName:string|null}
type Notice={id:string;title:string;message:string;timestamp:string;order:Purchase|null}
export function OrderUpdatesPage(){
 const {isAuthenticated,user,token}=useAuthStore()
 if(!isAuthenticated)return <AccountGate title="Sign in to view order notices" message="Order notices belong to your account."/>
 return <Archive key={user?.id??token} token={token}/>
}
function Archive({token}:{token:string|null}){
 const {t,language}=useWebLocale(),{navigate,goBack}=useNavigationStore(),locale=language==='bn'?'bn-BD':'en-BD'
 const number=(x:number)=>x.toLocaleString(locale,{maximumFractionDigits:2})
 const [filter,setFilter]=useState('all'),[page,setPage]=useState(1),[revision,reload]=useState(0)
 const [result,setResult]=useState<{rows:Notice[];pages:number;total:number}|null>(null),[error,setError]=useState(false),[expired,setExpired]=useState(false)
 useEffect(()=>{
   const ctrl=new AbortController();setResult(null);setError(false)
   ;(async()=>{try{
     const r=await fetch('/api/notifications/order-updates?'+new URLSearchParams({status:filter,page:String(page),limit:'20'}),{headers:token?{Authorization:'Bearer '+token}:{},signal:ctrl.signal,cache:'no-store'})
     if(ctrl.signal.aborted)return
     if(r.status===401||r.status===403){setExpired(true);return}
     const j=await r.json();if(!r.ok||!j.success||!Array.isArray(j.data)||!Number.isInteger(j.pagination?.totalPages))throw Error()
     if(ctrl.signal.aborted)return
     if(page>Math.max(1,j.pagination.totalPages)){setPage(Math.max(1,j.pagination.totalPages));return}
     setResult({rows:j.data,pages:j.pagination.totalPages,total:j.pagination.total})
   }catch{if(!ctrl.signal.aborted)setError(true)}})()
   return ()=>ctrl.abort()
 },[filter,page,revision,token])
 if(expired)return <AccountGate title="Session expired" message="Sign in again to view order notices."/>
 return <section className="mx-auto max-w-4xl space-y-4 px-4 py-6">
 <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-bold">{t('Order notices')}</h1><Button className="min-h-11" variant="outline" onClick={goBack}>{t('Go back')}</Button></header>
 <p className="text-sm text-muted-foreground">{t('Messages are historical. A linked status reflects the current shipment, not its status when the message was sent.')}</p>
 <label className="block space-y-1 text-sm font-medium"><span>{t('Current purchase status')}</span><select className="block min-h-11 max-w-full rounded-md border bg-background px-3" value={filter} onChange={e=>{setPage(1);setFilter(e.target.value)}}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select></label>
 {error?<p role="alert">{t('Could not load order notices.')} <Button className="min-h-11" variant="outline" onClick={()=>reload(v=>v+1)}>{t('Retry')}</Button></p>:!result?<p role="status">{t('Loading…')}</p>:<>
 <p aria-live="polite" className="text-sm">{t('Matching notices')}: {number(result.total)}</p>
 {!result.rows.length&&<p className="rounded-xl border p-4">{t('No order notices in this view.')}</p>}
 <div className="grid gap-3 md:grid-cols-2">{result.rows.map(n=>{const o=n.order,date=new Date(n.timestamp);return <article key={n.id} className="min-w-0 space-y-2 break-words rounded-xl border bg-card p-4">
 <h2 className="font-semibold">{n.title}</h2><p className="whitespace-pre-wrap text-sm">{n.message}</p>{Number.isFinite(date.getTime())&&<time dateTime={n.timestamp} className="text-xs text-muted-foreground">{date.toLocaleDateString(locale)}</time>}
 {o?<div className="space-y-1 rounded-lg bg-muted p-3 text-sm"><p>{t('Order reference')}: {o.orderNumber||o.orderId}</p>{o.supplierName&&<p>{t('Supplier')}: {o.supplierName}</p>}
 <p>{t(o.statusEvidence==='linked_shipment'?'Linked shipment status':'Current purchase status')}: {o.status?t(labels[o.status]||o.status):t('Unknown')}</p>
 {o.shipmentSummary?.length>0&&<p>{t('Recorded shipment statuses')}: {o.shipmentSummary.map(x=>(labels[x.status]?t(labels[x.status]):x.status)+' × '+number(x.count)).join(' · ')}</p>}
 {typeof o.totalAmount==='number'&&Number.isFinite(o.totalAmount)&&<p>{t('Parent order total')}: ৳{number(o.totalAmount)}</p>}</div>:<p className="text-sm text-muted-foreground">{t('No verified buyer order is attached to this notice.')}</p>}
 <div className="flex flex-wrap gap-2"><Button className="min-h-11" variant="outline" onClick={()=>navigate('notification-detail',{id:n.id})}>{t('Open notice')}</Button>{o&&<Button className="min-h-11" variant="outline" onClick={()=>navigate('order-detail',{orderId:o.orderId,...(o.shipmentId?{subOrderId:o.shipmentId}:{})})}>{t('View order')}</Button>}</div>
 </article>})}</div>
 {result.pages>1&&<nav aria-label={t('Order notice pages')} className="flex flex-wrap items-center justify-center gap-2"><Button variant="outline" className="min-h-11" disabled={page===1} onClick={()=>setPage(v=>v-1)}>{t('Previous')}</Button><span>{number(page)} / {number(result.pages)}</span><Button variant="outline" className="min-h-11" disabled={page>=result.pages} onClick={()=>setPage(v=>v+1)}>{t('Next')}</Button></nav>}
 </>}
 </section>
}
export default OrderUpdatesPage
