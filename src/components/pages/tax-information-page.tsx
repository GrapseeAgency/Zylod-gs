'use client'
import React,{useEffect,useState} from 'react'
import {ArrowLeft,Landmark,Loader2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {AccountGate} from '@/components/shared/account-gate'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'

type TaxData={taxId:string|null;taxIdStatus?:string;vatNumber?:string|null;vatNumberSupported?:boolean;taxJurisdiction?:string|null;filingStatus?:string;exemptionStatus?:string}
export function TaxInformationPage(){
 const {t}=useWebLocale(),{goBack,navigate}=useNavigationStore(),{user,isAuthenticated}=useAuthStore()
 const [data,setData]=useState<TaxData|null>(null),[tin,setTin]=useState(''),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false),[expired,setExpired]=useState(false),[retry,setRetry]=useState(0)
 const supplier=user?.userType==='supplier'
 useEffect(()=>{
  if(!isAuthenticated)return
  const c=new AbortController()
  setLoading(true);setError('');setSaved(false);setData(null)
  fetch('/api/profile/tax',{credentials:'include',signal:c.signal}).then(async res=>{
   if(res.status===401||res.status===403){if(!c.signal.aborted)setExpired(true);return}
   const j=await res.json().catch(()=>null)
   if(!res.ok||!j?.success||!j.data)throw new Error(j?.error||'Could not load tax information.')
   if(!c.signal.aborted){setData(j.data);setTin(j.data.taxId||'')}
  }).catch(e=>{if(!c.signal.aborted)setError(e.message)}).finally(()=>{if(!c.signal.aborted)setLoading(false)})
  return ()=>c.abort()
 },[isAuthenticated,user?.id,retry])
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(!supplier||!data||saving||!tin.trim())return
  setSaving(true);setError('');setSaved(false)
  try{
   const res=await fetch('/api/profile/tax',{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({taxId:tin.trim()})})
   const j=await res.json().catch(()=>null)
   if(res.status===401){setExpired(true);return}
   if(!res.ok||!j?.success)throw new Error(j?.error||'Could not save tax identification.')
   setData(prev=>prev?{...prev,...j.data}:null);setTin(j.data?.taxId??tin.trim());setSaved(true)
  }catch(e){setError(e instanceof Error?e.message:'Could not save tax identification.')}
  finally{setSaving(false)}
 }
 if(!isAuthenticated||expired)return <AccountGate title={t('Sign in to manage your tax information')} message={t('Sign in to view your recorded tax identification.')} />
 return <div className="min-h-screen bg-background pb-24"><main className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
  <header className="flex items-center gap-3"><Button variant="outline" size="icon" className="size-11 shrink-0" aria-label={t('Back')} onClick={goBack}><ArrowLeft className="size-5"/></Button><div><h1 className="text-xl font-bold">{t('Tax identification')}</h1><p className="text-sm text-muted-foreground">{t('Recorded tax identification is not proof of tax filing or exemption.')}</p></div></header>
  {loading&&<p role="status" className="p-4 flex gap-2 items-center"><Loader2 className="size-4 animate-spin"/>{t('Loading your account…')}</p>}
  {error&&<div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 text-destructive text-sm p-4">{t(error)}{!data&&<Button variant="outline" className="block mt-3 min-h-11" onClick={()=>setRetry(v=>v+1)}>{t('Retry')}</Button>}</div>}
  {data&&<form onSubmit={submit} className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-5">
    <h2 className="flex gap-2 items-center font-semibold"><Landmark className="size-5 text-primary"/>{t('Tax Registration Credentials')}</h2>
    <div><label htmlFor="tax-tin" className="block text-sm font-medium mb-2">{t('Tax identification number (TIN)')}</label><Input id="tax-tin" className="min-h-11" value={tin} readOnly={!supplier} onChange={e=>{setTin(e.target.value);setSaved(false)}} placeholder={t('Not recorded')} maxLength={60} required={supplier}/>
     <p className="text-sm text-muted-foreground mt-2">{t(data.taxIdStatus==='recorded_requires_review_if_legacy'?'Recorded identifier; legacy values require review.':'No identifier recorded.')}</p>
    </div>
    {!supplier&&<p className="text-sm text-muted-foreground">{t('Saving buyer tax identifiers is not supported.')}</p>}
    <dl className="space-y-3 text-sm border-t border-border pt-4"><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">{t('VAT registration (BIN)')}</dt><dd className="font-medium">{t('Not supported')}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">{t('Tax jurisdiction')}</dt><dd>{data.taxJurisdiction||t('Not recorded')}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">{t('Tax filing')}</dt><dd>{t('Not independently verified')}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">{t('Tax exemption')}</dt><dd>{t('Not recorded')}</dd></div></dl>
    {supplier&&<p className="text-sm text-muted-foreground">{t('Changes to verified legal details require review.')}</p>}
    {saved&&<p role="status" className="text-sm text-emerald-700">{t('Tax identification saved.')}</p>}
    <div className="flex flex-wrap gap-2 justify-end"><Button type="button" variant="outline" className="min-h-11" onClick={()=>navigate('orders')}>{t('Order statements & receipts')}</Button>{supplier&&<Button type="submit" className="min-h-11" disabled={saving||!tin.trim()||tin.trim()===(data.taxId||'')}>{saving&&<Loader2 className="size-4 animate-spin mr-2"/>}{t('Save changes')}</Button>}</div>
  </form>}
 </main></div>
}
export default TaxInformationPage
