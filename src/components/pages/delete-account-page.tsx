'use client'
import React,{useEffect,useState} from 'react'
import {AlertTriangle,ArrowLeft,Loader2} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {AccountGate} from '@/components/shared/account-gate'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'

export function DeleteAccountPage(){
 const {goBack,navigate}=useNavigationStore(),{user,isAuthenticated,logout}=useAuthStore(),{t}=useWebLocale()
 const [confirmation,setConfirmation]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[account,setAccount]=useState<{ordersCount?:number;productsCount?:number}|null>(null)
 useEffect(()=>{
  if(!isAuthenticated)return
  const c=new AbortController()
  fetch('/api/profile/account',{credentials:'include',signal:c.signal}).then(async res=>{if(res.ok){const j=await res.json();if(!c.signal.aborted)setAccount(j.data||null)}}).catch(()=>{})
  return()=>c.abort()
 },[isAuthenticated,user?.id])
 const deactivate=async(e:React.FormEvent)=>{
  e.preventDefault()
  if(confirmation!=='DELETE'||busy)return
  setBusy(true);setError('')
  try{
   const res=await fetch('/api/profile/account',{method:'DELETE',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmation:'DELETE',reason:reason.trim()})})
   const json=await res.json().catch(()=>null)
   if(!res.ok||!json?.success)throw new Error(json?.error||'Account deactivation could not be completed. Contact support.')
   await logout();navigate('welcome')
  }catch(e){setError(e instanceof Error?e.message:'Account deactivation could not be completed. Contact support.')}
  finally{setBusy(false)}
 }
 if(!isAuthenticated)return <AccountGate title={t('Sign in to manage your account')} message={t('Deactivation applies to your signed-in account.')}/>
 return <main className="max-w-2xl mx-auto p-4 sm:p-6 pb-24 space-y-4 min-h-[65vh]">
  <header className="flex items-start gap-3"><Button variant="outline" size="icon" className="size-11 shrink-0" aria-label={t('Back')} onClick={goBack}><ArrowLeft className="size-5"/></Button><div><h1 className="text-xl font-bold">{t('Deactivate account')}</h1><p className="text-sm text-muted-foreground">{t('Review the effect before confirming.')}</p></div></header>
  <section className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 sm:p-5 space-y-3">
   <h2 className="flex gap-2 items-center font-semibold"><AlertTriangle className="size-5 text-destructive"/>{t('Account access and records')}</h2>
   <p className="text-sm leading-relaxed">{t('Deactivation removes account access. Existing trade, financial and legal records are not permanently erased by this action. Unresolved orders, funds or seller obligations may require review first.')}</p>
   <button type="button" className="min-h-12 text-start underline" onClick={()=>navigate('data-deletion')}>{t('Request review of data deletion')}</button>
   <dl className="text-sm space-y-2 pt-2 border-t border-border"><div className="flex flex-wrap gap-2 justify-between"><dt>{t('Email Address')}</dt><dd className="break-all font-medium">{user?.email||t('Not provided')}</dd></div><div className="flex flex-wrap gap-2 justify-between"><dt>{t('Order records')}</dt><dd>{account?.ordersCount??'—'}</dd></div>{user?.userType==='supplier'&&<div className="flex flex-wrap gap-2 justify-between"><dt>{t('Product records')}</dt><dd>{account?.productsCount??'—'}</dd></div>}</dl>
  </section>
  <form onSubmit={deactivate} className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-4">
   <div><label htmlFor="deactivate-reason" className="block text-sm font-medium mb-2">{t('Reason (optional)')}</label><textarea id="deactivate-reason" rows={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} className="w-full min-h-20 rounded-lg border border-input bg-background p-3 focus-visible:outline-2 focus-visible:outline-primary"/></div>
   <div><label htmlFor="deactivate-confirm" className="block text-sm font-medium mb-2">{t('Type DELETE to confirm account deactivation.')}</label><Input id="deactivate-confirm" value={confirmation} onChange={e=>setConfirmation(e.target.value)} className="min-h-11" autoComplete="off"/></div>
   {error&&<p role="alert" className="text-sm text-destructive break-words">{t(error)}</p>}
   <div className="flex flex-wrap gap-2 justify-end"><Button type="button" variant="outline" className="min-h-11" onClick={()=>navigate('contact-us')}>{t('Contact Support')}</Button><Button type="submit" variant="destructive" className="min-h-11" disabled={confirmation!=='DELETE'||busy}>{busy&&<Loader2 className="size-4 mr-2 animate-spin"/>}{t('Deactivate account')}</Button></div>
  </form>
 </main>
}
export default DeleteAccountPage
