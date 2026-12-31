'use client'
import {useTheme} from 'next-themes'
import {useEffect,useState} from 'react'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {ReviewedAppearance} from '@/components/account/reviewed-appearance'
const btn='min-h-12 rounded-xl border border-border px-4 py-2 text-sm font-semibold'
export function ThemeSettingsPage(){
 const {language}=useWebLocale(),l=(en:string,bn:string)=>language==='bn'?bn:en
 const {theme,setTheme}=useTheme(),{isAuthenticated}=useAuthStore(),{goBack,navigate}=useNavigationStore(),[ready,setReady]=useState(false)
 useEffect(()=>setReady(true),[])
 const opts=[['light',l('Light','হালকা')],['dark',l('Dark','গাঢ়')],['system',l('Follow system','সিস্টেম অনুসরণ')]]
 return <main className="mx-auto w-full max-w-2xl space-y-4 p-4 pb-24"><button className={btn} onClick={goBack}>{l('Back','ফিরুন')}</button><h1 className="text-2xl font-bold">{l('Appearance','চেহারা')}</h1>
 <section className="space-y-3 rounded-2xl border bg-card p-4"><h2 className="text-lg font-semibold">{l('On this browser','এই ব্রাউজারে')}</h2><p className="text-sm text-muted-foreground">{l('Changes this browser only. It does not save an account preference.','শুধু এই ব্রাউজার বদলাবে। অ্যাকাউন্টে কোনো পছন্দ সংরক্ষিত হবে না।')}</p>
 <div className="flex flex-wrap gap-2">{opts.map(([v,name])=><button key={v} data-testid={'browser-theme-'+v} className={btn+' aria-pressed:bg-primary aria-pressed:text-white'} disabled={!ready} aria-pressed={ready&&theme===v} onClick={()=>setTheme(v)}>{name}</button>)}</div></section>
 {isAuthenticated?<ReviewedAppearance field="theme"/>:<button className={btn} onClick={()=>navigate('login')}>{l('Sign in to manage an account theme','অ্যাকাউন্ট থিম বদলাতে সাইন ইন করুন')}</button>}</main>
}
export default ThemeSettingsPage
