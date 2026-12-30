'use client'

import React,{useCallback,useEffect,useState} from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'

type LedgerRow={id:string;amount:number;method:string|null;reference:string|null;processedAt:string|null}
type RecordView={returnId:string;returnNumber:string|null;orderId:string;orderNumber:string|null;status:string;refund:LedgerRow|null}
type State={phase:'loading'|'unavailable'|'error'|'ready';record?:RecordView}
const str=(x:unknown)=>typeof x==='string'&&x.trim()?x:null
const methods:Record<string,string>={bank_transfer:'Bank transfer',mobile_banking:'Mobile banking',cash:'Cash'}
const statuses:Record<string,string>={pending:'Pending review',approved:'Approved',rejected:'Rejected',refunded:'Refunded'}
function readRecord(v:unknown,order:string,ret:string,refund:string|null):RecordView|null{
 if(!v||typeof v!=='object')return null
 const r=v as Record<string,unknown>
 if(!order||!ret||r.id!==ret||r.orderId!==order||!str(r.status)||r.sellerScoped===true)return null
 let row:LedgerRow|null=null
 if(refund!==null){
  if(!refund||!Array.isArray(r.refunds))return null
  const rows=r.refunds.filter(x=>x&&typeof x==='object'&&x.id===refund)
  if(rows.length!==1)return null
  const f=rows[0]
  if(f.status!=='processed'||typeof f.amount!=='number'||!Number.isFinite(f.amount)||f.amount<=0)return null
  row={id:refund,amount:f.amount,method:str(f.method),reference:str(f.reference),processedAt:str(f.processedAt)&&Number.isFinite(Date.parse(f.processedAt))?f.processedAt:null}
 }
 return {returnId:ret,returnNumber:str(r.returnNumber),orderId:order,orderNumber:str(r.orderNumber),status:r.status as string,refund:row}
}

/** Never identify an installment by amount or recency. The buyer must see the
 * exact ledger row named by this notice, or an honest unavailable state. */
export function ReturnNoticeRecord({orderId,returnId,refundId}:{orderId:string;returnId:string;refundId:string|null}){
 const {t,language}=useWebLocale(),{goBack,navigate}=useNavigationStore(),user=useAuthStore(s=>s.user)
 const [state,setState]=useState<State>({phase:'loading'}),[revision,setRevision]=useState(0)
 const retry=useCallback(()=>setRevision(v=>v+1),[])
 useEffect(()=>{
  const ctrl=new AbortController(),owner=user?.id
  if(!orderId||!returnId||refundId===''||!owner||user?.userType!=='buyer'){setState({phase:'unavailable'});return}
  setState({phase:'loading'})
  void(async()=>{try{
   const response=await fetch('/api/returns/'+encodeURIComponent(returnId),{credentials:'include',cache:'no-store',signal:ctrl.signal})
   const j=await response.json().catch(()=>null)
   if(ctrl.signal.aborted||useAuthStore.getState().user?.id!==owner)return
   if(!response.ok){setState({phase:response.status>=500?'error':'unavailable'});return}
   const record=j?.success?readRecord(j.data,orderId,returnId,refundId):null
   setState(record?{phase:'ready',record}:{phase:'unavailable'})
  }catch{if(!ctrl.signal.aborted&&useAuthStore.getState().user?.id===owner)setState({phase:'error'})}})()
  return()=>ctrl.abort()
 },[orderId,returnId,refundId,revision,user?.id,user?.userType])
 const r=state.record,f=r?.refund,locale=language==='bn'?'bn-BD':'en-BD'
 const value=(a:string,b:string)=> <div className="min-w-0 rounded-lg border p-3"><dt className="text-xs text-muted-foreground">{t(a)}</dt><dd className="mt-1 break-words [overflow-wrap:anywhere]">{b}</dd></div>
 return <main className="mx-auto w-full max-w-2xl space-y-4 p-4 pb-24" lang={language}>
  <Button variant="ghost" onClick={goBack} className="min-h-11">{t('Back')}</Button>
  <h1 className="text-xl font-bold">{t(refundId!==null?'Refund named in this notification':'Return linked to this decision')}</h1>
  {state.phase==='loading'?<p role="status">{t('Loading…')}</p>:state.phase!=='ready'||!r?<section role="alert" className="space-y-3">
   <p>{t(state.phase==='error'?'The related record could not be loaded.':'The specific refund or return could not be verified.')}</p>
   <Button variant="outline" className="min-h-11" onClick={retry}>{t('Retry')}</Button>
  </section>:<div className="space-y-4" data-testid="return-notice-record">
   <dl className="grid gap-2 sm:grid-cols-2">{value('Return reference',r.returnNumber??r.returnId)}{value('Order reference',r.orderNumber??r.orderId)}{value('Current return status',t(statuses[r.status]??r.status))}</dl>
   {f?<section className="space-y-3 rounded-xl border p-4" data-testid="notified-refund-installment">
    <h2 className="text-lg font-semibold">{t('Recorded refund installment')}</h2>
    <p className="text-sm">{t('This is a processed refund record, not confirmation that money reached a bank or wallet.')}</p>
    <dl className="grid gap-2 sm:grid-cols-2">{value('Recorded refund amount','৳'+f.amount.toLocaleString(locale,{minimumFractionDigits:2,maximumFractionDigits:20}))}{value('Refund record',f.id)}{value('Recorded method',f.method?t(methods[f.method]??f.method):t('Not recorded'))}{value('Recorded transfer reference',f.reference??t('Not recorded'))}{value('Recorded at',f.processedAt?new Date(f.processedAt).toLocaleString(locale):t('Not recorded'))}</dl>
   </section>:<p className="rounded-lg border p-3 text-sm">{t('A return decision is not a refund transfer. No refund installment was identified by this notice.')}</p>}
   <Button variant="outline" onClick={()=>navigate('return-detail',{orderId:r.orderId,returnId:r.returnId})} className="min-h-11 w-full">{t('View the full return')}</Button>
  </div>}
 </main>
}
