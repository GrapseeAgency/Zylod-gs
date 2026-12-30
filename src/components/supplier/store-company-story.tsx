'use client'
import {useWebLocale} from '@/lib/web-locale'
import {readStoreStory} from '@/lib/storefront-sections'

/** Seller-authored information, not an inspection or independently verified credential. */
export function PublicCompanyStory({raw,company}:{raw:unknown;company:string}){
  const {t}=useWebLocale(),story=readStoreStory(raw)
  if(!story)return <p role="status">{t('This supplier profile could not be read.')}</p>
  const rows=[['Founded',story.foundedYear],['Factory size (sq ft)',story.factorySizeSqFt],['Workforce',story.workforceCount],
    ['Monthly production capacity',story.productionCapacityMonthly],['Export markets',story.mainExportMarkets.join(', ')],
    ['Production equipment',story.machineryList.join(', ')],['Supplier-declared credentials',story.certifications.join(', ')]].filter(([,value])=>value)
  return <section className="max-w-3xl min-w-0 space-y-4 rounded-xl border bg-card p-4 [overflow-wrap:anywhere]">
    <h2 className="text-lg font-semibold">{t('Company profile')}: {company}</h2>
    <p className="text-sm text-muted-foreground">{t('Provided by the supplier. Product certification records are on the Certifications tab.')}</p>
    {story.aboutBio&&<p className="whitespace-pre-wrap text-sm">{story.aboutBio}</p>}
    {rows.length>0&&<dl className="grid gap-3 sm:grid-cols-2">{rows.map(([label,value])=><div key={label}><dt className="text-xs text-muted-foreground">{t(label)}</dt><dd className="mt-1 text-sm font-medium">{value}</dd></div>)}</dl>}
    {!rows.length&&!story.aboutBio&&<p>{t('This supplier has not published company profile details.')}</p>}
  </section>
}
