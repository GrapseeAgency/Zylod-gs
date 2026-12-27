'use client'

import React, { useEffect, useState } from 'react'
import { ArrowLeft, Loader2, ShieldCheck, UserRound, Building2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AccountGate } from '@/components/shared/account-gate'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useWebLocale } from '@/lib/web-locale'

type Profile = {
  id: string; userType: string; fullName?: string|null; email?: string|null; phone?: string|null
  isEmailVerified?: boolean; isPhoneVerified?: boolean
  buyerProfile?: {fullName:string; businessName?:string|null; businessType?:string|null}|null
  supplierProfile?: {companyName:string; tradeLicenseNumber:string}|null
}

export function EditProfilePage(){
  const {t}=useWebLocale()
  const {goBack,navigate}=useNavigationStore()
  const {user,isAuthenticated,updateUser}=useAuthStore()
  const [profile,setProfile]=useState<Profile|null>(null)
  const [name,setName]=useState(''), [business,setBusiness]=useState(''), [license,setLicense]=useState('')
  const [loading,setLoading]=useState(true), [saving,setSaving]=useState(false), [error,setError]=useState(''), [saved,setSaved]=useState(false), [retry,setRetry]=useState(0)
  const [expired,setExpired]=useState(false)
  useEffect(()=>{
    if(!isAuthenticated) return
    const controller=new AbortController()
    setLoading(true);setProfile(null);setError('');setExpired(false);setSaved(false)
    fetch('/api/profile/me',{credentials:'include',signal:controller.signal}).then(async response=>{
      if(response.status===401||response.status===403){if(!controller.signal.aborted)setExpired(true);return}
      const json=await response.json().catch(()=>null)
      if(!response.ok||!json?.success||!json.data)throw new Error(json?.error||'Could not load your profile.')
      if(controller.signal.aborted)return
      const p:Profile=json.data
      setProfile(p)
      setName(p.buyerProfile?.fullName||p.fullName||'')
      setBusiness(p.supplierProfile?.companyName||p.buyerProfile?.businessName||'')
      setLicense(p.supplierProfile?.tradeLicenseNumber||'')
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Could not load your profile.')}).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    return ()=>controller.abort()
  },[isAuthenticated,user?.id,retry])
  const supplier=profile?.userType==='supplier'
  const buyer=profile?.userType==='buyer'
  const save=async(e:React.FormEvent)=>{
    e.preventDefault()
    if(!profile||(!supplier&&!buyer)||saving)return
    setError('');setSaved(false);setSaving(true)
    try{
      // One persisted command, no fake success for unimplemented fields and no contact mutation.
      const payload=supplier?{companyName:business.trim(),tradeLicenseNumber:license.trim()}:{fullName:name.trim(),businessName:business.trim()}
      const res=await fetch('/api/profile/me',{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
      const json=await res.json().catch(()=>null)
      if(res.status===401){setExpired(true);return}
      if(!res.ok||!json?.success)throw new Error(json?.error||'Could not save your profile.')
      updateUser({fullName:supplier?business.trim():name.trim()})
      setSaved(true)
    }catch(e){setError(e instanceof Error?e.message:'Could not save your profile.')}
    finally{setSaving(false)}
  }
  if(!isAuthenticated||expired)return <AccountGate title={t('Sign in to edit your profile')} message={t('Sign in to view and manage your profile.')} />
  return <div className="min-h-screen bg-background pb-24">
    <main className="mx-auto max-w-3xl p-4 sm:p-6 space-y-4">
      <header className="flex items-center gap-3">
        <Button variant="outline" size="icon" className="size-11 shrink-0" aria-label={t('Back')} onClick={goBack}><ArrowLeft className="size-5"/></Button>
        <div className="min-w-0"><h1 className="text-xl font-bold">{t('Edit Profile')}</h1><p className="text-muted-foreground text-sm">{t('Manage the personal and business information stored on your account.')}</p></div>
      </header>
      {loading?<p role="status" className="p-5 flex gap-2 items-center"><Loader2 className="size-4 animate-spin"/>{t('Loading your account…')}</p>:null}
      {error&&<div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{t(error)} {!profile&&<Button variant="outline" className="min-h-11 mt-3 block" onClick={()=>setRetry(v=>v+1)}>{t('Retry')}</Button>}</div>}
      {profile&&<form onSubmit={save} className="space-y-4">
        <section className="bg-card border border-border rounded-2xl p-4 sm:p-6 space-y-4">
          <h2 className="flex items-center gap-2 font-semibold"><UserRound className="size-5 text-primary"/>{t('Account Credentials')}</h2>
          {buyer&&<div><label htmlFor="profile-full-name" className="text-sm font-medium block mb-1.5">{t('Full name')}</label><Input className="min-h-11" id="profile-full-name" value={name} onChange={e=>{setName(e.target.value);setSaved(false)}} maxLength={120} required/></div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0"><label htmlFor="profile-email" className="text-sm font-medium block mb-1.5">{t('Email Address')}</label><Input className="min-h-11 bg-muted" id="profile-email" value={profile.email||''} placeholder={t('Not provided')} readOnly aria-describedby="contact-policy"/><span className="mt-1 block text-xs text-muted-foreground">{t(profile.isEmailVerified?'Verified':'Not verified')}</span></div>
            <div className="min-w-0"><label htmlFor="profile-phone" className="text-sm font-medium block mb-1.5">{t('Phone Number')}</label><Input className="min-h-11 bg-muted" id="profile-phone" value={profile.phone||''} placeholder={t('Not provided')} readOnly aria-describedby="contact-policy"/><span className="mt-1 block text-xs text-muted-foreground">{t(profile.isPhoneVerified?'Verified':'Not verified')}</span></div>
          </div>
          <p id="contact-policy" className="flex gap-2 items-start text-sm text-muted-foreground"><ShieldCheck className="size-5 shrink-0 text-primary"/>{t('Verified contact changes require a separate verification workflow, which is not available here. Your email and phone cannot be edited on this page.')}</p>
        </section>
        {(buyer||supplier)&&<section className="bg-card border border-border rounded-2xl p-4 sm:p-6 space-y-4">
          <h2 className="flex items-center gap-2 font-semibold"><Building2 className="size-5 text-primary"/>{t('Business Information')}</h2>
          <div><label htmlFor="profile-business-name" className="text-sm font-medium block mb-1.5">{t(supplier?'Company name':'Business name')}</label><Input id="profile-business-name" className="min-h-11" value={business} onChange={e=>{setBusiness(e.target.value);setSaved(false)}} maxLength={120} required={supplier}/></div>
          {supplier&&<div><label htmlFor="profile-license" className="text-sm font-medium block mb-1.5">{t('Trade License')}</label><Input id="profile-license" className="min-h-11" value={license} onChange={e=>{setLicense(e.target.value);setSaved(false)}} maxLength={60} required/><p className="mt-2 text-xs text-muted-foreground">{t('Changes to verified legal details require review.')}</p></div>}
          {supplier&&<div className="flex gap-2 flex-wrap"><Button type="button" variant="outline" className="min-h-11" onClick={()=>navigate('tax-information')}>{t('Tax identification')}</Button><Button type="button" variant="outline" className="min-h-11" onClick={()=>navigate('seller-verification')}>{t('Verification')}</Button></div>}
        </section>}
        {saved&&<p role="status" className="text-sm font-medium text-emerald-700">{t('Profile updated successfully.')}</p>}
        {(supplier||buyer)&&<div className="flex flex-wrap items-center justify-end gap-2"><Button type="button" variant="outline" className="min-h-11" onClick={goBack}>{t('Cancel')}</Button><Button type="submit" className="min-h-11" disabled={saving}>{saving?<Loader2 className="size-4 animate-spin mr-2"/>:null}{t('Save changes')}</Button></div>}
      </form>}
    </main>
  </div>
}
export default EditProfilePage
