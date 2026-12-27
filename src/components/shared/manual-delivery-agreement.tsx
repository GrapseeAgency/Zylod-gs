'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { explicitWholesaleHundredths } from '@/lib/explicit-wholesale-decimal'
import { Truck, RefreshCw, AlertTriangle } from 'lucide-react'
import { useAuthStore } from '@/store/auth-store'

type Quote = {
  id: string; revision: number; amount: number; currency: 'BDT'; terms: string
  expiresAt: string | null; proposedAt: string; status: string; effectiveStatus: string
  closedAt: string | null; closureNote: string | null
}
type Agreement = {
  orderId: string; shipmentId: string; role: 'buyer'|'supplier'|'admin'; shipmentStatus: string
  mode: 'separate_unquoted'|'marketplace_quoted'; latestQuote: Quote|null; history: Quote[]; olderRevisionCount: number
  canPropose: boolean; canDecide: boolean; canWithdraw: boolean
}
const PRE_DISPATCH = ['pending','confirmed','packed']
const money = (quote: Quote) => `৳${quote.amount.toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} BDT`
const date = (d: string | null) => d ? new Date(d).toLocaleString() : null
const statuses: Record<string,string> = { proposed:'Awaiting buyer decision', accepted:'Buyer accepted', declined:'Buyer declined', withdrawn:'Supplier withdrew', superseded:'Superseded by new proposal', expired:'Expired before acceptance', closed_unaccepted:'Shipment closed before acceptance' }
const amountValue = (raw: string) => {
  const minor = explicitWholesaleHundredths(raw, 10_000_000)
  return minor === null ? null : minor / 100
}
export function ManualDeliveryAgreement({ orderId, shipmentId }: { orderId:string; shipmentId:string }) {
  const token=useAuthStore(s=>s.token)
  const [agreement,setAgreement]=useState<Agreement|null>(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [saving,setSaving]=useState(false)
  const [proposing,setProposing]=useState(false)
  const [amount,setAmount]=useState('')
  const [terms,setTerms]=useState('')
  const [expiry,setExpiry]=useState('')
  const [confirmKey,setConfirmKey]=useState('')
  const [decisionNote,setDecisionNote]=useState('')
  const endpoint='/api/orders/'+encodeURIComponent(orderId)+'/shipments/'+encodeURIComponent(shipmentId)+'/delivery-agreement'
  const load=useCallback(async(signal?:AbortSignal)=>{
    setLoading(true);setError('')
    try{
      const res=await fetch(endpoint,{credentials:'include',cache:'no-store',...(token?{headers:{Authorization:'Bearer '+token}}:{}),signal})
      const j=await res.json().catch(()=>null)
      if(!res.ok||!j?.success)throw Error(j?.error||'Separate delivery agreement unavailable')
      if(!signal?.aborted)setAgreement(j.data)
    }catch(e){if(!signal?.aborted){setError(e instanceof Error?e.message:'Separate delivery agreement unavailable');setAgreement(null)}}
    finally{if(!signal?.aborted)setLoading(false)}
  },[endpoint,token])
  useEffect(()=>{const controller=new AbortController();setConfirmKey('');setProposing(false);setNotice('');void load(controller.signal);return()=>controller.abort()},[load])
  const latest=agreement?.latestQuote
  const key=latest?latest.id+':'+latest.revision:''
  const value=amountValue(amount)
  const refresh=()=>{setConfirmKey('');setProposing(false);setNotice('');void load()}
  const change=async(method:'POST'|'PATCH',body:unknown)=>{
    if(saving)return
    setSaving(true);setError('');setNotice('')
    try{
      const res=await fetch(endpoint,{method,credentials:'include',headers:{'content-type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
      const j=await res.json().catch(()=>null)
      if(res.status===409){
        // Never silently approve a new revision after a conflict.
        const conflict=j?.error||'Delivery agreement changed. Review the new revision.'
        setConfirmKey('');setProposing(false);setDecisionNote('')
        await load();setError(conflict);return
      }
      if(!res.ok||!j?.success)throw Error(j?.error||'Could not record delivery agreement')
      setConfirmKey('');setProposing(false);setDecisionNote('');setAmount('');setTerms('');setExpiry('')
      setNotice(j.message||'Separate delivery decision recorded.')
      await load()
    }catch(e){setError(e instanceof Error?e.message:'Network error. Refresh the current agreement before retrying.')}
    finally{setSaving(false)}
  }
  const propose=(e:React.FormEvent)=>{
    e.preventDefault()
    if(!agreement?.canPropose||value===null||terms.trim().length<10||saving)return
    let expiresAt:string|null=null
    if(expiry){const when=new Date(expiry);if(!Number.isFinite(when.getTime())||when.getTime()<=Date.now()){setError('Use a future expiry or leave it blank.');return};expiresAt=when.toISOString()}
    void change('POST',{expectedRevision:latest?.revision??null,amount:value,currency:'BDT',terms:terms.trim(),expiresAt})
  }
  const act=(action:'accept'|'decline'|'withdraw')=>{
    if(!latest||saving||(action==='accept'&&confirmKey!==key))return
    void change('PATCH',{action,quoteId:latest.id,revision:latest.revision,...(decisionNote.trim()?{note:decisionNote.trim()}: {})})
  }
  if(agreement?.mode==='marketplace_quoted')return null
  if(loading&&!agreement)return <p role="status" className="text-xs text-muted-foreground py-2">Checking separate delivery terms…</p>
  return <section aria-label="Separate delivery agreement" className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-900 p-3 space-y-3 min-w-0">
    <div className="flex flex-wrap justify-between items-start gap-2">
      <div className="min-w-0">
        <h3 className="font-semibold text-sm flex items-center gap-2"><Truck className="h-4 w-4 shrink-0"/> Separate delivery agreement</h3>
        <p className="text-xs text-muted-foreground mt-1">This shipment was not quoted by marketplace checkout. Any agreed delivery fee is separate from the recorded order total. This workflow records terms only, not payment, escrow, courier booking or collection.</p>
      </div>
      <button type="button" disabled={loading||saving} onClick={refresh} className="min-h-11 inline-flex gap-1 items-center border rounded-lg px-2 text-xs disabled:opacity-50"><RefreshCw size={14}/> Refresh</button>
    </div>
    {notice&&<p role="status" className="text-xs text-emerald-700 dark:text-emerald-300 break-words">{notice}</p>}
    {error&&<p role="alert" className="text-xs text-red-700 dark:text-red-300 flex gap-1.5 break-words"><AlertTriangle size={15} className="shrink-0"/>{error}</p>}
    {!loading&&agreement&&<>
      {!PRE_DISPATCH.includes(agreement.shipmentStatus)&&<p className="text-xs text-muted-foreground">This shipment is no longer eligible for new delivery terms. Any recorded agreement remains history only; contact support for a separate change or settlement question.</p>}
      {latest?<div className="bg-white dark:bg-neutral-950 border rounded-lg p-3 space-y-2">
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <span className="font-medium text-xs break-words">Revision {latest.revision} · {statuses[latest.effectiveStatus]??latest.effectiveStatus}</span>
          <span className="font-semibold text-sm text-primary">{money(latest)}</span>
        </div>
        <p className="text-sm whitespace-pre-wrap break-words">{latest.terms}</p>
        <p className="text-xs text-muted-foreground">Proposed {date(latest.proposedAt)} · {latest.expiresAt?'Expires '+date(latest.expiresAt):'No supplier expiry specified'}{latest.closedAt?' · decision '+date(latest.closedAt):''}</p>
        {latest.closureNote&&<p className="text-xs text-muted-foreground break-words">Decision note: {latest.closureNote}</p>}
        {latest.status==='accepted'&&<p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">Buyer accepted these exact separate terms. The recorded marketplace order payment did not change. Any external settlement is not verified by this record.</p>}
      </div>:<p className="text-sm text-muted-foreground">No separate supplier proposal has been recorded for this shipment.</p>}
      {agreement.canPropose&&!proposing&&<button type="button" className="min-h-11 w-full sm:w-auto px-3 rounded-lg border text-sm font-medium text-primary" onClick={()=>{setProposing(true);setAmount('');setTerms('');setExpiry('');setError('')}}>{latest?.status==='proposed'?'Propose revised delivery terms':'Propose separate delivery terms'}</button>}
      {agreement.canPropose&&proposing&&<form onSubmit={propose} className="bg-white dark:bg-neutral-950 rounded-lg border p-3 space-y-3">
        <p className="text-xs text-muted-foreground">Enter the actual seller-arranged delivery price and terms. A new revision replaces any pending proposal, but only the buyer can accept it. Do not include payment credentials or customer private data.</p>
        <label className="block text-sm">Separate delivery fee (BDT)
          <span className="block text-xs text-muted-foreground">Enter an exact BDT amount with up to two decimal places, using Bangla or English digits.</span>
          <input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} disabled={saving} placeholder="e.g. 50.00 or ০.০০" className="w-full min-h-11 mt-1 px-3 rounded-lg border bg-transparent text-sm"/>
        </label>
        <label className="block text-sm">Actual delivery arrangement and terms
          <textarea required minLength={10} maxLength={1000} rows={3} value={terms} onChange={e=>setTerms(e.target.value)} disabled={saving} className="w-full mt-1 p-2 rounded-lg border bg-transparent text-sm" placeholder="What this fee covers, how the separate delivery will be arranged, and any agreed limitations"/>
        </label>
        <label className="block text-sm">Valid until (optional)
          <input type="datetime-local" value={expiry} onChange={e=>setExpiry(e.target.value)} disabled={saving} className="w-full min-h-11 mt-1 px-3 rounded-lg border bg-transparent text-sm"/>
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving||value===null||terms.trim().length<10} className="min-h-11 px-3 rounded-lg bg-primary text-white text-sm font-medium disabled:opacity-50">{saving?'Recording…':'Send exact proposal'}</button>
          <button type="button" disabled={saving} onClick={()=>setProposing(false)} className="min-h-11 px-3 border rounded-lg text-sm">Close</button>
        </div>
      </form>}
      {(agreement.canDecide||agreement.canWithdraw)&&latest&&<div className="space-y-2">
        {agreement.canDecide&&<label className="flex items-start gap-2 text-xs leading-relaxed">
          <input type="checkbox" checked={confirmKey===key} onChange={e=>setConfirmKey(e.target.checked?key:'')} disabled={saving} className="mt-1 h-4 w-4 shrink-0"/>
          <span>I have reviewed revision {latest.revision} and accept its exact separate delivery fee ({money(latest)}) and terms. This does not charge me in the marketplace checkout.</span>
        </label>}
        <label className="block text-xs">Optional decision note<input value={decisionNote} maxLength={500} onChange={e=>setDecisionNote(e.target.value)} disabled={saving} placeholder="Reason or clarification" className="w-full min-h-11 mt-1 px-2 rounded-lg border bg-transparent text-sm"/></label>
        <div className="flex flex-wrap gap-2">
          {agreement.canDecide&&<>
            <button type="button" disabled={saving||confirmKey!==key} onClick={()=>act('accept')} className="min-h-11 px-3 rounded-lg bg-primary text-white text-sm font-medium disabled:opacity-50">Accept exact revision {latest.revision}</button>
            <button type="button" disabled={saving} onClick={()=>act('decline')} className="min-h-11 px-3 rounded-lg border text-sm">Decline revision {latest.revision}</button>
          </>}
          {agreement.canWithdraw&&<button type="button" disabled={saving} onClick={()=>act('withdraw')} className="min-h-11 px-3 rounded-lg border text-sm">Withdraw pending proposal</button>}
        </div>
      </div>}
      {agreement.history.length>1&&<details className="text-xs">
        <summary className="cursor-pointer min-h-10 flex items-center">Earlier delivery proposals ({agreement.history.length-1}{agreement.olderRevisionCount?'+':''})</summary>
        <ul className="space-y-2">{agreement.history.slice(1).map(q=><li key={q.id} className="border rounded-lg bg-white dark:bg-neutral-950 p-2">
          <p className="font-medium break-words">Revision {q.revision} · {statuses[q.effectiveStatus]??q.status} · {money(q)}</p><p className="whitespace-pre-wrap break-words mt-1">{q.terms}</p><p className="text-muted-foreground mt-1">{date(q.proposedAt)}</p>
        </li>)}</ul>
      </details>}
    </>}
  </section>
}
