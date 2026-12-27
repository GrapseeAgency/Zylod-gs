'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, Building2, Camera, CheckCircle2, ChevronLeft, ChevronRight, Edit3, FileText, Globe, HeartHandshake, LayoutDashboard, Package, Plus, Search, Settings, ShieldCheck, Star, Store, Truck, Warehouse } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageLoader } from '@/components/ui/page-loader'
import { AccountGate } from '@/components/shared/account-gate'
import { useAuthStore } from '@/store/auth-store'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import { useWebLocale } from '@/lib/web-locale'

type SellerAccount={id:string;userType:string;email:string|null;phone:string|null;avatarUrl:string|null;isEmailVerified?:boolean;isPhoneVerified?:boolean;supplierProfile:{id:string;companyName:string;verificationStatus:string;ratingAvg:number;ratingCount:number;tradeLicenseNumber:string|null}}
type Listing={id:string;name:string;sku:string|null;unit:string;bundleSize:number|null;moq:number;basePrice:number;stockQuantity:number;thumbnailUrl:string|null;images:{imageUrl:string}[];isActive:boolean;isApproved:boolean;variants:{id:string}[]}
type Catalog={items:Listing[];total:number;page:number;totalPages:number}
type Reviews={averageRating:number;totalReviews:number;storeAverageRating:number;storeTotalReviews:number}

/** Public supplier profiles must use the actual supplier storefront. The
 * private seller account never displays the viewer as someone else's store. */
export function SellerProfilePage(){
  const {currentPage,pageParams,setCurrentPage}=useNavigationStore()
  const {isAuthenticated,user}=useAuthStore()
  const {t}=useWebLocale()
  const target=currentPage==='profile'?'':pageParams.supplierId||pageParams.sellerId||pageParams.id||''
  const [ready,setReady]=useState(false)
  useEffect(()=>{if(target)setCurrentPage('seller-storefront',{supplierId:target})},[target,setCurrentPage])
  useEffect(()=>{if(isAuthenticated){setReady(true);return}const id=setTimeout(()=>setReady(true),1500);return()=>clearTimeout(id)},[isAuthenticated])
  if(target)return <PageLoader label={t('Opening supplier storefront…')}/>
  if(!ready)return <PageLoader label={t('Loading Profile…')}/>
  if(!isAuthenticated||!user)return <AccountGate title={t("Seller sign-in required")} message="Sign in with a supplier account to see your live dashboard." showBecomeSupplier/>
  if(user.userType!=='supplier')return <AccountGate title={t("Supplier accounts only")} message="This seller account belongs to a supplier. Switch to your supplier account to manage a store." showBecomeSupplier/>
  return <SellerAccountProfile key={user.id}/>
}

function SellerAccountProfile(){
  const {navigate,goBack}=useNavigationStore()
  const {token}=useAuthStore()
  const {formatPrice}=useCurrencyStore()
  const {t}=useWebLocale()
  const [profile,setProfile]=useState<SellerAccount|null>(null)
  const [reviews,setReviews]=useState<Reviews|null>(null)
  const [catalog,setCatalog]=useState<Catalog|null>(null)
  const [accountError,setAccountError]=useState('')
  const [catalogError,setCatalogError]=useState('')
  const [reviewsError,setReviewsError]=useState('')
  const [loading,setLoading]=useState(true)
  const [loadingCatalog,setLoadingCatalog]=useState(true)
  const [search,setSearch]=useState('')
  const [page,setPage]=useState(1)
  const [retry,setRetry]=useState(0)
  const fetchJson=useCallback(async(path:string,signal:AbortSignal)=>{
    const res=await fetch(path,{credentials:'include',signal,...(token?{headers:{Authorization:`Bearer ${token}`}}:{})})
    const j=await res.json().catch(()=>null)
    if(!res.ok||!j?.success)throw new Error(j?.error||`Could not load information (HTTP ${res.status}).`)
    return j.data
  },[token])
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setProfile(null);setAccountError('');setReviewsError('')
    fetchJson('/api/profile/me',controller.signal).then((data:SellerAccount)=>{if(!controller.signal.aborted){if(data.userType!=='supplier'||!data.supplierProfile?.id)throw new Error('Supplier account required.');setProfile(data)}}).catch(e=>{if(!controller.signal.aborted)setAccountError(e.message)}).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    fetchJson('/api/supplier/reviews',controller.signal).then((data:Reviews)=>{if(!controller.signal.aborted)setReviews(data)}).catch(e=>{if(!controller.signal.aborted)setReviewsError(e.message)})
    return()=>controller.abort()
  },[fetchJson,retry])
  useEffect(()=>{
    const controller=new AbortController();setLoadingCatalog(true);setCatalogError('')
    const q=new URLSearchParams({limit:'12',page:String(page),...(search.trim()?{search:search.trim()}:{})})
    const timer=setTimeout(()=>fetchJson('/api/supplier/products?'+q,controller.signal).then((data:Catalog)=>{if(!controller.signal.aborted){if(!Array.isArray(data?.items))throw new Error('Catalog response unavailable.');setCatalog(data)}}).catch(e=>{if(!controller.signal.aborted){setCatalogError(e.message);setCatalog(null)}}).finally(()=>{if(!controller.signal.aborted)setLoadingCatalog(false)}),200)
    return()=>{clearTimeout(timer);controller.abort()}
  },[fetchJson,page,search,retry])
  if(loading)return <PageLoader label={t('Loading Profile…')}/>
  if(!profile)return <section className="max-w-md mx-auto p-6 text-center space-y-4"><h1 className="font-bold text-xl">{t('Seller account unavailable')}</h1><p role="alert" className="text-sm text-muted-foreground">{accountError||t('Could not load your seller account.')}</p><Button type="button" onClick={()=>setRetry(n=>n+1)} className="min-h-11">{t('Retry')}</Button></section>
  const seller=profile.supplierProfile
  const actions=[
    {label:'Seller Hub',icon:LayoutDashboard,page:'seller-dashboard'},
    {label:'Manage listings',icon:Package,page:'product-listings-manager'},
    {label:'Orders',icon:Truck,page:'seller-order-management'},
    {label:'Quote Requests',icon:FileText,page:'customer-rfq-inbox'},
    {label:'Inventory',icon:Warehouse,page:'inventory-management'},
    {label:'Verification',icon:ShieldCheck,page:'seller-verification'},
    {label:'Seller Support',icon:HeartHandshake,page:'seller-support'},
    {label:'Language & Currency',icon:Globe,page:'language-settings'},
  ]
  return <main className="max-w-5xl mx-auto px-3 sm:px-5 py-4 space-y-5 text-foreground min-w-0">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <Button variant="ghost" type="button" onClick={goBack} className="min-h-11 gap-2 px-2"><ArrowLeft className="h-4 w-4" aria-hidden/>{t('Back')}</Button>
      <Button variant="outline" type="button" onClick={()=>navigate('account-settings')} className="min-h-11 gap-2"><Settings className="h-4 w-4" aria-hidden/>{t('Settings')}</Button>
    </header>
    <section className="bg-card border border-border rounded-2xl p-4 sm:p-6 space-y-4">
      <div className="flex items-start gap-4 min-w-0">
        <button type="button" aria-label={t('Change profile photo')} onClick={()=>navigate('profile-photo')} className="relative shrink-0 w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-muted grid place-items-center border border-border focus-visible:outline-2 focus-visible:outline-primary overflow-hidden">
          {profile.avatarUrl?<img src={profile.avatarUrl} alt="" className="w-full h-full object-cover"/>:<Building2 className="h-8 w-8 text-muted-foreground" aria-hidden/>}
          <span className="absolute bottom-0 right-0 bg-primary text-primary-foreground rounded-tl-lg p-1"><Camera className="h-4 w-4" aria-hidden/></span>
        </button>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground">{t('My Seller Portal')}</p>
          <h1 className="text-xl sm:text-2xl font-bold break-words">{seller.companyName}</h1>
          <p className="text-sm text-muted-foreground break-words">{profile.email||profile.phone||t('No contact details on file')}</p>
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="inline-flex items-center gap-1 rounded-full border px-2 py-1" data-testid="seller-kyc-status"><ShieldCheck className="h-4 w-4" aria-hidden/>{t('KYC Status')}: {t(seller.verificationStatus)}</span>
            {!!seller.ratingCount&&seller.ratingAvg>0?<span className="inline-flex gap-1 items-center"><Star className="h-4 w-4 text-amber-500" aria-hidden/>{seller.ratingAvg.toFixed(1)} · {seller.ratingCount} {t('reviews')}</span>:<span className="text-muted-foreground">{t('No rated reviews yet')}</span>}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={()=>navigate('edit-profile')} variant="outline" className="min-h-11 flex-1 sm:flex-none gap-2"><Edit3 className="h-4 w-4" aria-hidden/>{t('Edit Profile')}</Button>
        <Button onClick={()=>navigate('seller-storefront',{supplierId:seller.id})} className="min-h-11 flex-1 sm:flex-none gap-2"><Store className="h-4 w-4" aria-hidden/>{t('View public storefront')}</Button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
        <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">{t('Trade License')}</p><p className="font-semibold break-words">{seller.tradeLicenseNumber||t('Not provided')}</p></div>
        <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">{t('Contact verification')}</p><p className="font-semibold">{profile.isEmailVerified&&profile.isPhoneVerified?t('Email and phone verified'):profile.isEmailVerified?t('Email verified'):profile.isPhoneVerified?t('Phone verified'):t('Contact not verified')}</p></div>
      </div>
    </section>
    <nav aria-label={t('Seller account actions')} className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
      {actions.map(({label,icon:Icon,page})=><button key={page} type="button" onClick={()=>navigate(page)} className="min-w-0 min-h-[76px] text-left flex flex-col gap-2 bg-card border border-border rounded-xl p-3 hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-primary"><Icon className="h-5 w-5 text-primary" aria-hidden/><span className="text-sm font-semibold leading-snug break-words">{t(label)}</span></button>)}
    </nav>
    <section className="bg-card border border-border rounded-2xl p-4 sm:p-5 space-y-4" aria-labelledby="seller-own-catalog">
      <div className="flex items-center justify-between gap-2 flex-wrap"><h2 id="seller-own-catalog" className="font-bold text-lg">{t('Your listings')}{catalog?` (${catalog.total})`:''}</h2><Button className="min-h-11 gap-2" onClick={()=>navigate('seller-add-product')}><Plus className="h-4 w-4" aria-hidden/>{t('Add Product')}</Button></div>
      <div className="relative"><Search className="h-4 w-4 text-muted-foreground absolute left-3 top-3.5" aria-hidden/><Input aria-label={t('Search your own listings')} placeholder={t('Search your own listings')} value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} className="min-h-11 pl-9"/></div>
      {loadingCatalog?<PageLoader label={t('Loading listings…')} className="min-h-0"/>:catalogError?<div role="alert" className="space-y-2"><p className="text-destructive text-sm">{catalogError}</p><Button variant="outline" onClick={()=>setRetry(n=>n+1)} className="min-h-11">{t('Retry')}</Button></div>:!catalog?.items.length?<p className="text-sm text-muted-foreground py-4">{search?t('No products match your search.'):t('No listings yet')}</p>:
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {catalog.items.map(p=><li key={p.id} className="border border-border rounded-xl p-3 space-y-3 min-w-0" data-testid="owned-seller-listing">
            <div className="flex items-start gap-3 min-w-0"><div className="w-16 h-16 shrink-0 bg-muted rounded-lg grid place-items-center overflow-hidden">{p.thumbnailUrl||p.images?.[0]?.imageUrl?<img src={p.thumbnailUrl||p.images[0].imageUrl} alt="" className="w-full h-full object-contain" loading="lazy"/>:<Package className="w-6 h-6 text-muted-foreground" aria-hidden/>}</div><div className="min-w-0"><h3 className="font-semibold text-sm leading-snug break-words">{p.name}</h3><p className="text-xs text-muted-foreground break-words">{p.sku||t('No SKU provided')}</p><p className="text-sm font-semibold text-primary">{formatPrice(p.basePrice)} / {p.bundleSize&&p.bundleSize>1?t('bundle'):p.unit}</p></div></div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span className="rounded-full border px-2 py-1">{t(!p.isActive?'Hidden':p.isApproved?'Approved':'Pending review')}</span><span>{t('Stock')}: {p.stockQuantity}</span><span>{t('MOQ')}: {p.moq}</span></div>
            <div className="flex flex-wrap gap-2"><Button variant="outline" className="min-h-11 flex-1" onClick={()=>navigate('seller-edit-product',{productId:p.id})}>{t('Edit')}</Button>{p.isActive&&p.isApproved&&<Button variant="ghost" className="min-h-11 flex-1" onClick={()=>navigate('product-detail',{productId:p.id})}>{t('View listing')}</Button>}</div>
          </li>)}
        </ul>}
      {catalog&&catalog.totalPages>1&&<div className="flex items-center justify-between gap-2"><Button variant="outline" className="min-h-11" disabled={page<=1||loadingCatalog} onClick={()=>setPage(n=>n-1)}><ChevronLeft className="h-4 w-4"/>{t('Previous')}</Button><span aria-live="polite" className="text-sm text-muted-foreground">{page} / {catalog.totalPages}</span><Button variant="outline" className="min-h-11" disabled={page>=catalog.totalPages||loadingCatalog} onClick={()=>setPage(n=>n+1)}>{t('Next')}<ChevronRight className="h-4 w-4"/></Button></div>}
    </section>
    <section className="bg-card border border-border rounded-2xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-lg">{t('Buyer Reviews')}</h2><Button variant="outline" className="min-h-11" onClick={()=>navigate('seller-reviews')}>{t('View reviews')}</Button></div>
      {reviewsError?<p role="alert" className="text-sm text-muted-foreground">{reviewsError}</p>:reviews?<div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><div className="bg-muted/50 p-3 rounded-xl"><p className="text-xs text-muted-foreground">{t('Recent product reviews')}</p><p className="font-semibold">{reviews.totalReviews?`${reviews.averageRating.toFixed(1)} · ${reviews.totalReviews} ${t('reviews')}`:t('No reviews yet')}</p></div><div className="bg-muted/50 p-3 rounded-xl"><p className="text-xs text-muted-foreground">{t('Recent store reviews')}</p><p className="font-semibold">{reviews.storeTotalReviews?`${reviews.storeAverageRating.toFixed(1)} · ${reviews.storeTotalReviews} ${t('reviews')}`:t('No reviews yet')}</p></div></div>:<p role="status" className="text-sm text-muted-foreground">{t('Loading reviews…')}</p>}
    </section>
  </main>
}
export default SellerProfilePage
