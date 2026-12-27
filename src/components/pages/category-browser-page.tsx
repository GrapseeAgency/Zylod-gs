'use client'

import { useWebLocale } from '@/lib/web-locale'
import React, { useState, useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronRight } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { ArrowLeft, HelpCircle, Smartphone, Shirt, HeartPulse, Wrench, Armchair, Package, Car, Sprout, HardHat, Sparkles, Search, AlertTriangle, Layers } from 'lucide-react'
import { PageLoader } from '@/components/ui/page-loader'
interface CategoryNode {
  id: string
  name: string
  slug: string
  iconUrl: string | null
  productCount?: number
  children?: CategoryNode[]
}

/** Icon matched from the category slug — presentational only. */
function categoryIcon(slug: string) {
  const map: Record<string, typeof Smartphone> = {
    electronics: Smartphone,
    'mobile-accessories': Smartphone,
    garments: Shirt,
    'garments-apparel': Shirt,
    textiles: Shirt,
    'textiles-fabrics': Shirt,
    'health-medical': HeartPulse,
    'medical-supplies': HeartPulse,
    construction: HardHat,
    'construction-hardware': HardHat,
    'home-garden': Armchair,
    packaging: Package,
    'packaging-printing': Package,
    automotive: Car,
    'automotive-transport': Car,
    agriculture: Sprout,
    'agriculture-food': Sprout,
    beauty: Sparkles,
    'beauty-personal-care': Sparkles,
  }
  return map[slug] || Layers
}

export function CategoryBrowserPage() {
  const {t}=useWebLocale()
  const {navigate,goBack}=useNavigationStore()
  const [search,setSearch]=useState('')
  const [categories,setCategories]=useState<CategoryNode[]>([])
  const [isLoading,setIsLoading]=useState(true)
  const [loadError,setLoadError]=useState('')
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    setIsLoading(true);setLoadError('');setCategories([])
    fetch('/api/categories',{signal:controller.signal}).then(async res=>{
      const json=await res.json().catch(()=>null)
      if(!res.ok||!json?.success||!Array.isArray(json.data))throw Error('Categories are unavailable right now.')
      if(!controller.signal.aborted)setCategories(json.data)
    }).catch(()=>{if(!controller.signal.aborted)setLoadError('Categories are unavailable right now.')}).finally(()=>{if(!controller.signal.aborted)setIsLoading(false)})
    return()=>controller.abort()
  },[retry])
  const filteredCategories=useMemo(()=>{
    const q=search.trim().toLowerCase()
    if(!q)return categories
    const flat:CategoryNode[]=[]
    const flatten=(rows:CategoryNode[])=>rows.forEach(c=>{flat.push(c);if(c.children)flatten(c.children)})
    flatten(categories)
    return flat.filter(c=>c.name.toLowerCase().includes(q)||c.slug.toLowerCase().includes(q))
  },[categories,search])
  return <div className="min-h-screen bg-background pb-24 md:pb-8 text-foreground">
    <header className="sticky top-0 z-40 bg-card border-b border-border h-14 flex items-center justify-between px-4 md:hidden">
      <Button variant="ghost" size="icon" className="size-11" onClick={goBack} aria-label={t('Go back')}><ArrowLeft className="size-5"/></Button>
      <span className="text-lg font-bold text-primary">Zylod</span>
      <Button variant="ghost" size="icon" className="size-11" onClick={()=>navigate('help-center')} aria-label={t('Help')}><HelpCircle className="size-5"/></Button>
    </header>
    <div className="max-w-6xl mx-auto px-3 sm:px-5 py-5 md:py-7 space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{t('Explore Categories')}</h1>
        <p className="text-sm text-muted-foreground">{t('Browse real wholesale categories and find the products you need.')}</p>
      </div>
      <div className="relative max-w-lg">
        <Search className="absolute left-3 top-3.5 size-4 text-muted-foreground pointer-events-none" aria-hidden/>
        <input type="search" aria-label={t('Search wholesale categories...')} placeholder={t('Search wholesale categories...')} value={search} onChange={e=>setSearch(e.target.value)} className="w-full h-12 pl-10 pr-3 bg-card border border-border rounded-xl text-sm focus-visible:outline-2 focus-visible:outline-primary"/>
      </div>
      {isLoading&&<PageLoader label={t('Loading categories…')}/>}
      {!isLoading&&loadError&&<div role="alert" className="border border-border rounded-xl p-5 space-y-3"><p>{t(loadError)}</p><Button variant="outline" className="min-h-11" onClick={()=>setRetry(v=>v+1)}>{t('Retry')}</Button></div>}
      {!isLoading&&!loadError&&filteredCategories.length===0&&<div className="border border-border rounded-xl p-5 text-center space-y-3"><Layers className="size-9 mx-auto text-muted-foreground"/><p className="text-sm">{search.trim()?t('No categories match your search.'):t('No categories are available yet.')}</p>{search.trim()&&<Button variant="outline" className="min-h-11" onClick={()=>setSearch('')}>{t('Clear search')}</Button>}</div>}
      {!isLoading&&!loadError&&filteredCategories.length>0&&<div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3" aria-label={t('Categories')}>
        {filteredCategories.map(cat=>{
          const Icon=categoryIcon(cat.slug),children=cat.children||[]
          return <a key={cat.id} href={'/?page=category-products&category='+encodeURIComponent(cat.slug)} onClick={e=>{if(e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){e.preventDefault();navigate('category-products',{category:cat.slug})}}} className="min-w-0 min-h-28 sm:min-h-32 rounded-2xl border border-border bg-card p-3 sm:p-4 space-y-2 hover:border-primary/50 hover:bg-primary/[0.025] focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 transition-colors">
            <div className="flex items-center justify-between gap-2"><span className="size-10 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0"><Icon className="size-5" aria-hidden/></span><ChevronRight className="size-4 text-muted-foreground shrink-0" aria-hidden/></div>
            <h2 className="text-sm sm:text-base font-semibold break-words [overflow-wrap:anywhere] leading-snug">{cat.name}</h2>
            {children.length>0?<><p className="text-xs text-muted-foreground">{children.length} {t('subcategories')}</p><p className="text-xs text-muted-foreground break-words">{children.slice(0,2).map(c=>c.name).join(' · ')}</p></>:cat.productCount!==undefined?<p className="text-xs text-muted-foreground">{cat.productCount} {t('listed products')}</p>:<p className="text-xs text-muted-foreground">{t('Browse Products')}</p>}
          </a>
        })}
      </div>}
    </div>
  </div>
}
export default CategoryBrowserPage
