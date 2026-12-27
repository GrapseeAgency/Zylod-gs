'use client'
import React from 'react'
import {AlertCircle,ArrowLeft,HelpCircle} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'

export function AccountSuspendedPage(){
 const {navigate,goBack,pageParams}=useNavigationStore(),{t}=useWebLocale()
 // A credential-verified sign-in may forward these values. This public page
 // never queries another person's account by email and cannot establish status.
 const reason=pageParams.reason||'',reference=pageParams.reference||''
 const status=pageParams.status==='banned'?'banned':pageParams.status==='suspended'?'suspended':null
 return <main className="min-h-[70vh] max-w-2xl mx-auto px-4 py-6 sm:py-10 space-y-5">
  <header className="flex items-center justify-between gap-3"><Button variant="outline" className="min-h-11" onClick={goBack}><ArrowLeft className="size-4 mr-2"/>{t('Back')}</Button><Button variant="ghost" className="min-h-11" onClick={()=>navigate('help-center')}><HelpCircle className="size-4 mr-2"/>{t('Help')}</Button></header>
  <section className="rounded-2xl border border-border bg-card p-5 sm:p-8 space-y-4">
   <AlertCircle className="size-10 text-primary"/>
   <h1 className="text-2xl font-bold">{t('Account access unavailable')}</h1>
   <p className="text-sm text-muted-foreground leading-relaxed">{t(status?'Sign-in reported a restriction on your account.':'Sign in to establish the current status of your account. This page cannot look up private account information.')}</p>
   {status&&<dl className="space-y-3 text-sm"><div><dt className="font-semibold">{t('Reported status')}</dt><dd>{t(status)}</dd></div><div><dt className="font-semibold">{t('Reason')}</dt><dd className="break-words">{reason||t('Not available')}</dd></div><div><dt className="font-semibold">{t('Reference')}</dt><dd className="font-mono break-all">{reference||t('Not available')}</dd></div></dl>}
   <div className="flex flex-wrap gap-2"><Button className="min-h-11" onClick={()=>navigate('login')}>{t('Return to sign in')}</Button><Button variant="outline" className="min-h-11" onClick={()=>navigate('contact-us')}>{t('Contact Support')}</Button></div>
   <p className="text-xs text-muted-foreground">{t('Support can review a restriction. Include the reference shown above, if available.')}</p>
  </section>
 </main>
}
export default AccountSuspendedPage
