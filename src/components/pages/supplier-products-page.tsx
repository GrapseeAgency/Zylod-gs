'use client'

import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useNavigationStore } from '@/store/navigation-store'
import {StoreInquiryAction} from '@/components/supplier/store-inquiry-action'
import {useWebLocale} from '@/lib/web-locale'
import {PublicCatalogBrowser} from '@/components/supplier/public-catalog-browser'
import {
  ArrowLeft, Bell, Star, Store,
  CheckCircle2, Package, MapPin, AlertCircle, RefreshCw
} from 'lucide-react'

interface SupplierProfile {
  id: string
  companyName: string
  verificationStatus: string
  ratingAvg: number
  ratingCount: number
  productCount: number
  warehouseCity: string
  warehouseDistrict: string
}

export function SupplierProductsPage({pageParams:_pageParams}:{pageParams?:Record<string,string>}){
  const storeParams=useNavigationStore(s=>s.pageParams),params=_pageParams||storeParams||{}
  const supplierId=params.supplierId||params.id||''
  return <SupplierCatalogBody key={supplierId} supplierId={supplierId}/>
}
function SupplierCatalogBody({supplierId}:{supplierId:string}){
  const navigate=useNavigationStore(s=>s.navigate)
  const {t,language}=useWebLocale(),count=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD')
  const [profile, setProfile] = useState<SupplierProfile | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)
  const fetchProfile = useCallback(async () => {
    if (!supplierId) return
    setProfileError(null)
    try {
      const res = await fetch(`/api/suppliers/${encodeURIComponent(supplierId)}`,{cache:'no-store'})
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success || data.data?.id!==supplierId) {
        setProfileError(res.status===404?'This supplier is unavailable.':'Could not load the supplier profile.')
        setProfile(null)
        return
      }
      setProfile(data?.data || null)
    } catch {
      setProfile(null);setProfileError('Could not load the supplier profile.')
    }
  }, [supplierId])

  useEffect(()=>{if(supplierId)void fetchProfile()},[supplierId,fetchProfile])

  const initials = useMemo(() => {
    if (!profile?.companyName) return ''
    return profile.companyName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('')
  }, [profile])

  /* ─── No supplier selected — honest state ─── */
  if (!supplierId) {
    return (
      <div className="min-h-screen bg-background pb-24 md:pb-10 text-slate-900 dark:text-neutral-100">
        <main className="px-4 py-16 max-w-lg mx-auto text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 flex items-center justify-center mb-4">
            <Store className="h-9 w-9 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
          </div>
          <h1 className="text-base font-black text-slate-900 dark:text-neutral-100">{t('No supplier selected')}</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-2 max-w-xs mx-auto leading-relaxed">
            {t('Open a supplier profile to browse their live product listings.')}
          </p>
          <Button
            onClick={() => navigate('suppliers')}
            className="mt-6 bg-primary hover:bg-primary/90 text-white font-bold text-xs h-11 px-6 rounded-2xl shadow-md"
          >
            {t('Verified suppliers')}
          </Button>
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background pb-24 md:pb-10 text-slate-900 dark:text-neutral-100">
      {/* Top Header */}
      <header className="md:hidden sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs">
        <div className="flex items-center justify-between mb-1">
          <button onClick={() => navigate('seller-storefront',{supplierId})} className="grid h-11 w-11 place-items-center text-slate-700 dark:text-neutral-300" aria-label={t('Back to supplier storefront')}>
            <ArrowLeft className="h-6 w-6 text-primary" />
          </button>
          <span className="text-xl font-black tracking-tight text-primary">Zylod</span>
          <button onClick={() => navigate("notifications")} className="p-1 text-slate-700 dark:text-neutral-300" title={t('Notifications')} aria-label={t('Notifications')}>
            <Bell className="h-6 w-6" />
          </button>
        </div>
      </header>
      <h1 className="hidden md:block text-2xl font-bold text-slate-900 dark:text-neutral-100 px-6 pt-6">{t('Supplier products')}</h1>

      <main className="px-4 py-4 space-y-4 max-w-lg mx-auto md:max-w-4xl md:px-6">
        {/* Supplier Profile Card — real data or real error */}
        {profileError ? (
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-rose-200 shadow-2xs flex flex-col items-start gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-xs font-black text-slate-900 dark:text-neutral-100">{t('Could not load the supplier profile.')}</h3>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1 leading-relaxed">{t(profileError)}</p>
              </div>
            </div>
            <Button
              variant="outline"
              onClick={fetchProfile}
              className="h-9 px-4 rounded-xl text-xs font-bold bg-white dark:bg-gray-900 text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 flex items-center gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('Try again')}
            </Button>
          </div>
        ) : !profile ? (
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
            <div className="flex items-center gap-3.5">
              <Skeleton className="w-16 h-16 rounded-2xl" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-28" />
              </div>
            </div>
            <Skeleton className="h-14 w-full rounded-2xl" />
          </div>
        ) : (
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-4">
            <div className="flex items-center gap-3.5">
              {/* Neutral logo box — initials from the real company name */}
              <div className="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-gray-900 dark:bg-gray-800 border border-slate-200 dark:border-neutral-800 flex items-center justify-center shrink-0">
                {initials ? (
                  <span className="text-sm font-black text-slate-600 dark:text-neutral-400 dark:text-neutral-500 dark:text-gray-300">{initials}</span>
                ) : (
                  <Store className="h-6 w-6 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h1 className="text-base font-black text-slate-900 dark:text-neutral-100 leading-tight">
                    {profile.companyName}
                  </h1>
                  {profile.verificationStatus === 'approved' && (
                    <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                  )}
                </div>
                <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {profile.verificationStatus === 'approved'
                    ? t('Verified supplier')
                    : t('Supplier verification is not approved.')}
                </p>
              </div>
            </div>

            {(profile.warehouseCity || profile.warehouseDistrict) && (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 font-medium">
                <MapPin className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 dark:text-neutral-400 shrink-0" />
                <span>
                  {profile.warehouseCity}
                  {profile.warehouseCity && profile.warehouseDistrict ? ', ' : ''}
                  {profile.warehouseDistrict}
                </span>
              </div>
            )}

            {/* Stats Metric Strip — only metrics that exist in the database */}
            <div className="grid grid-cols-2 divide-x divide-slate-100 dark:divide-neutral-800 bg-slate-50 dark:bg-background rounded-2xl p-3 text-center">
              <div className="flex flex-col items-center">
                <div className="flex items-center gap-1 text-xs font-black text-slate-900 dark:text-neutral-100">
                  <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                  {profile.ratingCount > 0 ? count(profile.ratingAvg) : '—'}
                </div>
                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {profile.ratingCount > 0 ? `${t('Rating')} (${count(profile.ratingCount)})` : t('No recorded reviews')}
                </span>
              </div>

              <div className="flex flex-col items-center">
                <div className="flex items-center gap-1 text-xs font-black text-slate-900 dark:text-neutral-100">
                  <Package className="h-3.5 w-3.5 text-primary/80" />
                  {count(profile.productCount)}
                </div>
                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {t('Published listings')}
                </span>
              </div>
            </div>

            {profile.id===supplierId&&profile.companyName&&(
              <StoreInquiryAction key={profile.id} supplierId={profile.id} supplierName={profile.companyName} wide/>
            )}
          </div>
        )}

        {profile?.id===supplierId&&<PublicCatalogBrowser supplierId={supplierId}/>}
      </main>
    </div>
  )
}

export default SupplierProductsPage
