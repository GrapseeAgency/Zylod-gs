'use client'

import { useEffect, useState } from 'react'
import { ArrowLeft, Building2, ChevronRight, MapPin, Search, ShieldCheck, Star } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { useWebLocale } from '@/lib/web-locale'

type Supplier = { id: string; companyName: string; city: string; district: string; productCount: number; rating: number | null; reviewCount: number }
type Result = { items: Supplier[]; total: number; nextCursor: string | null }
type Read = { key: string; data?: Result; error?: true }
const btn = 'min-h-11 rounded-lg border border-border px-4 py-2 font-medium disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-primary'

export function SuppliersDirectoryPage() {
  const { navigate, goBack } = useNavigationStore()
  const { language, t } = useWebLocale()
  const [search, setSearch] = useState('')
  const [trail, setTrail] = useState<string[]>([''])
  const [read, setRead] = useState<Read | null>(null)
  const [attempt, setAttempt] = useState(0)
  const q = search.trim(), after = trail.at(-1) || ''
  const key = JSON.stringify([q, after, attempt])
  const view = read?.key === key ? read : undefined

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q })
        if (after) params.set('after', after)
        const response = await fetch('/api/suppliers/directory?' + params, { signal: controller.signal, cache: 'no-store' })
        const body = await response.json()
        if (!response.ok || !body?.success || !Array.isArray(body.data?.items)) throw new Error()
        if (!controller.signal.aborted) setRead({ key, data: body.data })
      } catch { if (!controller.signal.aborted) setRead({ key, error: true }) }
    }, q && !after ? 250 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [q, after, key])

  const number = new Intl.NumberFormat(language === 'bn' ? 'bn-BD' : 'en-BD')
  const setQuery = (value: string) => { setSearch(value); setTrail(['']) }
  const data = view?.data
  return <main className="mx-auto min-h-screen max-w-5xl px-4 pb-28 pt-5 sm:px-6 md:pt-10">
    <button type="button" onClick={goBack} className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground"><ArrowLeft size={16}/>{t('Back')}</button>
    <header className="max-w-2xl">
      <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t('Verified suppliers')}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('Find an approved supplier by company or warehouse location. Open a storefront to check its published listings.')}</p>
      <label className="mt-5 block text-sm font-semibold" htmlFor="verified-supplier-search">{t('Company, city or district')}</label>
      <div className="relative mt-1.5">
        <Search aria-hidden="true" className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground"/>
        <input id="verified-supplier-search" type="search" maxLength={160} value={search} onChange={e=>setQuery(e.target.value)}
          className="h-11 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm focus-visible:ring-2 focus-visible:ring-primary"/>
      </div>
    </header>
    <section className="mt-6" aria-label={t('Supplier directory results')} aria-busy={!view}>
      {!view && <p role="status" className="text-sm text-muted-foreground">{t('Loading suppliers…')}</p>}
      {view?.error && <div role="alert" className="space-y-3 rounded-lg border p-4"><p>{t('Could not load the supplier directory.')}</p>
        <button className={btn} onClick={()=>setAttempt(a=>a+1)}>{t('Try again')}</button></div>}
      {data && <>
        <div role="status" className="mb-3 flex flex-wrap justify-between gap-2 text-sm text-muted-foreground"><span>{t('Matching suppliers')}: {number.format(data.total)}</span><span>{t('Sorted by company name')}</span></div>
        {data.items.length===0 && <div className="space-y-3 rounded-lg border p-5">
          <p>{t(after?'No more suppliers at this position.':q?'No approved suppliers match this search.':'No approved suppliers are listed yet.')}</p>
          {q && <button className={btn} onClick={()=>setQuery('')}>{t('Clear search')}</button>}
        </div>}
        <ul className="grid gap-3 md:grid-cols-2">{data.items.map(s => {
          const params = new URLSearchParams({ page:'seller-storefront', supplierId:s.id })
          const location = [...new Set([s.city,s.district].filter(Boolean))].join(', ')
          return <li key={s.id}><a href={'/?'+params} onClick={e=>{
            if (e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return
            e.preventDefault(); navigate('seller-storefront',{supplierId:s.id})
          }} className="flex h-full items-start gap-3 rounded-xl border bg-card p-4 hover:border-primary/50 focus-visible:outline-primary">
            <Building2 aria-hidden="true" size={21} className="mt-0.5 shrink-0 text-primary"/>
            <div className="min-w-0 flex-1">
              <h2 className="flex items-start gap-2"><span className="break-words font-semibold">{s.companyName}</span><ShieldCheck aria-hidden="true" size={16} className="mt-1 shrink-0 text-emerald-600"/></h2>
              {location && <p className="mt-1 flex items-start gap-1 break-words text-xs text-muted-foreground"><MapPin aria-hidden="true" size={13} className="shrink-0"/>{location}</p>}
              <p className="mt-2 text-sm">{t('Published listings')}: {number.format(s.productCount)}</p>
              <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">{s.rating===null?<span>{t('No recorded reviews')}</span>:<>
                <Star aria-hidden="true" size={13}/><span>{number.format(Math.round(s.rating*10)/10)} / {number.format(5)} · {t('Reviews')}: {number.format(s.reviewCount)}</span></>}</p>
            </div>
            <ChevronRight aria-hidden="true" size={16} className="mt-1 shrink-0 text-muted-foreground"/>
          </a></li>
        })}</ul>
      </>}
      {(trail.length>1 || data?.nextCursor) && <nav aria-label={t('Supplier directory pages')} className="mt-5 flex flex-wrap items-center gap-2 text-sm">
        <button className={btn} disabled={trail.length===1} onClick={()=>setTrail(old=>old.slice(0,-1))}>{t('Previous suppliers')}</button>
        <span className="px-1">{t('Page')} {number.format(trail.length)}</span>
        <button className={btn} disabled={!data?.nextCursor} onClick={()=>{if(data?.nextCursor)setTrail(old=>[...old,data.nextCursor!])}}>{t('Next suppliers')}</button>
      </nav>}
    </section>
  </main>
}
export default SuppliersDirectoryPage
