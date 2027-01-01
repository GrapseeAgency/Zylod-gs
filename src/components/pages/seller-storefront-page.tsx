'use client';
import {PublicListingCard,supplierCardData} from '@/components/supplier/public-listing-card'
import {SupplierFollowControl} from '@/components/supplier/supplier-follow-control'
import {useWebLocale} from '@/lib/web-locale'
import {PublicCompanyStory} from '@/components/supplier/store-company-story'
import {StoreInquiryAction} from '@/components/supplier/store-inquiry-action'

import React, { useEffect, useState } from 'react';
import {useAuthStore} from '@/store/auth-store'
import { useNavigationStore } from '@/store/navigation-store';
import { ArrowLeft, Edit, Package, Share2, Star, ImageOff, Store, AlertCircle, ShieldCheck, BadgePercent } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import StorefrontCertifications, { StorefrontCertRollup } from '@/components/supplier/storefront-certifications';
import StorefrontWarehouses, { WarehouseRow } from '@/components/supplier/storefront-warehouses';
import StorefrontReviews, { StorefrontReviewRow } from '@/components/supplier/storefront-reviews';
import StorefrontCampaigns from '@/components/supplier/storefront-campaigns';

interface StorefrontData {
  id?: string;
  companyName?: string;
  verificationStatus?: string;
  ratingAvg?: number;
  ratingCount?: number;
  storeCustomization?: { customSections?:string|null; bannerUrl?: string | null; logoUrl?: string | null; theme?: string; layout?: string } | null;
  products?: Record<string,unknown>[];
  featuredProducts?:Record<string,unknown>[];featuredReadable?:boolean;
  _count?: { products?: number; supplierReviews?: number };
  // Task 96: the server-computed rollup of the Task-92 certification rail
  // across this store's PUBLIC products. Null/absent = honest empty state.
  certificationRollup?: StorefrontCertRollup | null;
  // Task 98: the supplier's ACTIVE ship-from locations (public projection).
  warehouses?: WarehouseRow[];
  // Task 105: the store's real buyer reviews (public projection, `mine`
  // marked server-side for the signed-in viewer only).
  reviews?: StorefrontReviewRow[];
}

/** Initials circle from the store's real company name (up to 2 letters). */
function StoreInitials({ name, className }: { name: string; className: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w.charAt(0).toUpperCase())
    .join('') || '?';
  return (
    <div
      className={`${className} flex items-center justify-center bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400 dark:text-gray-300 font-black select-none`}
      aria-label={name}
    >
      {initials}
    </div>
  );
}

export const SellerStorefrontPage = () => {
  const viewedSupplierId=useNavigationStore(s=>s.pageParams.supplierId||s.pageParams.id||''),owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),token=useAuthStore(s=>s.token)
  const initialTab=useNavigationStore(s=>s.pageParams.tab==='featured'?'featured':'products')
  return <StoreView key={JSON.stringify([viewedSupplierId,owner,token,initialTab])} viewedSupplierId={viewedSupplierId} token={token} initialTab={initialTab}/>
}
function StoreView({viewedSupplierId,token,initialTab}:{viewedSupplierId:string;token:string|null;initialTab:string}){
  const [shareResult,setShareResult]=useState(''),controller=React.useRef<AbortController|null>(null)
  const {goBack,navigate}=useNavigationStore();
  const [data, setData] = useState<StorefrontData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // Task 105: extracted so the Reviews tab can trigger a refresh after a
  // write — the header aggregates and the list re-render from the same
  // source of truth (the storefront API), never local guesses.
  const fetchStore = React.useCallback(async () => {
    controller.current?.abort();const c=new AbortController;controller.current=c;setLoading(true);setError('');setData(null)
    try {
      const url = viewedSupplierId
        ? `/api/supplier/storefront?supplierId=${encodeURIComponent(viewedSupplierId)}`
        : '/api/supplier/storefront';
      const res = await fetch(url, {credentials:'include',cache:'no-store',signal:c.signal,headers:token?{Authorization:'Bearer '+token}:{}});
      const json = await res.json();
      if(c.signal.aborted)return
      if (res.ok && json.success && json.data?.id && (!viewedSupplierId||json.data.id===viewedSupplierId)) {
        setError('');
        setData(json.data);
      } else {
        // Real API error surfaced — no demo content is substituted.
        setError(json.error || 'Store profile not available');
      }
    } catch (e) {
      if(c.signal.aborted)return;console.error(e);
      setError('Could not reach the store service');
    } finally {
      if(!c.signal.aborted)setLoading(false);
    }
  }, [viewedSupplierId,token]);

  useEffect(() => {
    void fetchStore();return()=>controller.current?.abort()
  }, [fetchStore]);

  const companyName = data?.companyName ?? '';
  const {t,language}=useWebLocale()
  const listings=(data?.products??[]).map(supplierCardData).filter(p=>p!==null)
  const collection=(data?.featuredProducts??[]).map(supplierCardData).filter(p=>p!==null)
  const productCount=listings.length
  const count=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD')
  // Task 115: the campaign rail needs the supplier's profile id — present
  // on both the own view (data.id) and the visitor view (param).
  const campaignSupplierId = data?.id || viewedSupplierId;

  return (
    <div data-rendered-store={data?.id??''} className="min-h-screen bg-gray-50 dark:bg-gray-950 dark:bg-gray-900 pb-20 md:pb-8">
      {shareResult==='copied'&&<p role="status" className="px-4">{language==='bn'?'প্রকাশ্য দোকানের লিংক কপি হয়েছে।':'Public store link copied.'}</p>}
      {/* Banner Area — neutral gradient when no real banner is set */}
      <div className="relative h-48 bg-gradient-to-r from-gray-200 to-gray-300 dark:from-gray-800 dark:to-gray-700">
        {loading ? (
          <Skeleton className="w-full h-full" />
        ) : data?.storeCustomization?.bannerUrl ? (
          <img src={data.storeCustomization.bannerUrl} alt="Store Banner" className="w-full h-full object-cover" />
        ) : !error ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-gray-400 dark:text-gray-500 dark:text-gray-400 gap-1">
            <ImageOff className="w-8 h-8" />
            <span className="text-[11px]">No banner set yet</span>
          </div>
        ) : null}
        <div className="absolute top-4 left-4 right-4 flex justify-between items-center">
          <button onClick={goBack} className="md:hidden p-2 bg-black/50 text-white rounded-full backdrop-blur-sm">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex gap-2">
            {/* Edit only makes sense on the signed-in supplier's OWN storefront */}
            {!viewedSupplierId && data?.id && (
              <button className="p-2 bg-black/50 text-white rounded-full backdrop-blur-sm" onClick={() => navigate('store-banner-editor')}>
                <Edit className="w-5 h-5" />
              </button>
            )}
            <button data-share-public-store aria-label="Share public storefront" disabled={!data?.id}
              onClick={async () => {
                if(!data?.id)return;const shareUrl=new URL('/',window.location.origin);shareUrl.search=new URLSearchParams({page:'seller-storefront',supplierId:data.id}).toString();setShareResult('')
                try {
                  if (typeof navigator !== 'undefined' && navigator.share) {
                    await navigator.share({ title: data?.companyName || 'Zylod storefront', url: shareUrl.href })
                  } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
                    await navigator.clipboard.writeText(shareUrl.href);setShareResult('copied')
                    toast.success('Storefront link copied to clipboard')
                  } else {
                    toast.info('Sharing not supported on this device')
                  }
                } catch {
                  /* user dismissed share sheet — no toast */
                }
              }}
              className="p-2 bg-black/50 text-white rounded-full backdrop-blur-sm"
            >
              <Share2 className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {error ? (
        /* Honest state — no demo store content is invented */
        <div className="px-4 py-16 text-center">
          <AlertCircle className="w-12 h-12 text-gray-300 dark:text-gray-600 dark:text-gray-400 dark:text-gray-500 mx-auto mb-3" />
          <h2 className="text-base font-bold text-gray-800 dark:text-gray-200">Store profile not available</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-1 max-w-xs mx-auto">{error}</p>
          <Button onClick={goBack} className="mt-4">Go Back</Button>
        </div>
      ) : (
        <>
          {/* Profile Header */}
          <div className="px-4 relative pt-12 pb-4 bg-white dark:bg-gray-900 dark:bg-gray-800 shadow-sm mb-2">
            <div className="absolute -top-10 left-4">
              {loading ? (
                <Skeleton className="w-20 h-20 rounded-xl border-4 border-white dark:border-gray-800" />
              ) : data?.storeCustomization?.logoUrl ? (
                <img src={data.storeCustomization.logoUrl} alt="Logo" className="w-20 h-20 rounded-xl border-4 border-white dark:border-gray-800 object-cover bg-white dark:bg-gray-900" />
              ) : companyName ? (
                <StoreInitials name={companyName} className="w-20 h-20 rounded-xl border-4 border-white dark:border-gray-800 text-2xl" />
              ) : (
                <div className="w-20 h-20 rounded-xl border-4 border-white dark:border-gray-800 bg-gray-200 dark:bg-gray-700 flex items-center justify-center text-gray-500 dark:text-gray-400 dark:text-gray-500">
                  <Store className="w-8 h-8" />
                </div>
              )}
            </div>

            <div className="flex justify-between items-start mb-2">
              <div>
                <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 dark:text-white flex items-center gap-2">
                  {loading ? <Skeleton className="w-32 h-6" /> : companyName || 'Unnamed store'}
                </h1>
                <div className="flex items-center text-sm text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-1 gap-3">
                  {/* Verified only reflects the real KYC verification status */}
                  {data?.verificationStatus === 'approved' && (
                    <span className="flex items-center gap-1 text-green-600">Verified</span>
                  )}
                  {typeof data?._count?.products === 'number' && (
                    <span>{t('Published listings')}: {count(data._count.products)}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 mt-4 py-3 border-t border-gray-100 dark:border-gray-800 dark:border-gray-700">
              {/* Only real, sourced metrics are displayed */}
              <div className="text-center">
                <div className="text-sm font-bold dark:text-white flex items-center gap-1">
                  {loading
                    ? '-'
                    : data?.ratingCount && data.ratingCount > 0
                      ? count(data.ratingAvg??0)
                      : '—'}
                  <Star className="w-3 h-3 inline text-amber-400 mb-0.5" fill="currentColor" />
                </div>
                <div className="text-[10px] text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase">{t('Rating')}</div>
              </div>
              <div className="w-px h-8 bg-gray-200 dark:bg-gray-700" />
              <div className="text-center">
                <div className="text-sm font-bold dark:text-white">{loading ? '-' : count(data?.ratingCount??0)}</div>
                <div className="text-[10px] text-gray-500 dark:text-gray-400 dark:text-gray-500 uppercase">{t('Reviews')}</div>
              </div>
              {viewedSupplierId && !loading && data?.id && companyName && (
                <><StoreInquiryAction key={data.id} supplierId={data.id} supplierName={companyName}/><SupplierFollowControl supplierId={data.id}/></>
              )}
            </div>
          </div>

          {/* Tabs Content */}
          <Tabs defaultValue={initialTab} className="w-full">
            <div className="bg-white dark:bg-gray-900 dark:bg-gray-800 px-4 pt-2 sticky top-0 z-10 shadow-sm">
              <TabsList className="w-full h-auto p-0 bg-transparent gap-6 flex justify-start overflow-x-auto scrollbar-hide border-b border-gray-200 dark:border-gray-800 dark:border-gray-700 rounded-none">
                <TabsTrigger value="products" className="p-0 pb-3 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">{t('Products')}</TabsTrigger>
                <TabsTrigger value="featured" className="p-0 pb-3 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">{t('Featured listings')}</TabsTrigger>
                <TabsTrigger value="certifications" className="p-0 pb-3 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">
                  {t('Certifications')}{!loading && data?.certificationRollup && data.certificationRollup.total > 0 ? ` (${count(data.certificationRollup.total)})` : ''}
                </TabsTrigger>
                <TabsTrigger value="locations" className="p-0 pb-3 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">
                  Locations{!loading && data?.warehouses && data.warehouses.length > 0 ? ` (${data.warehouses.length})` : ''}
                </TabsTrigger>
                <TabsTrigger value="reviews" className="p-0 pb-3 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">
                  {t('Reviews')}{!loading && data?.ratingCount ? ` (${count(data.ratingCount)})` : ''}
                </TabsTrigger>
                <TabsTrigger value="campaigns" className="p-0 pb-3 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">
                  <span className="flex items-center gap-1"><BadgePercent className="w-3.5 h-3.5" />Campaigns</span>
                </TabsTrigger>
                <TabsTrigger value="story" className="p-0 pb-3 rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none">{t('Company profile')}</TabsTrigger>
              </TabsList>
            </div>

            <div className="p-4">
              <TabsContent value="products" className="mt-0 outline-none">
                <div className="grid grid-cols-2 gap-3">
                  {loading ? (
                    [1, 2, 3, 4].map(i => <Skeleton key={i} className="aspect-[3/4] rounded-xl" />)
                  ) : productCount === 0 ? (
                    <div className="col-span-full text-center py-10">
                      <Package className="w-10 h-10 text-gray-300 dark:text-gray-600 dark:text-gray-400 dark:text-gray-500 mx-auto mb-2" />
                      <h3 className="text-sm font-bold text-gray-700 dark:text-gray-300">No products listed yet</h3>
                      <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-1">This store has not published any approved products.</p>
                    </div>
                  ) : (
                    listings.map(item=><PublicListingCard key={item.id} item={item}/>)
                  )}
                </div>
                {data?.id&&typeof data._count?.products==='number'&&data._count.products>productCount&&<div className="mt-4 space-y-2">
                  <p className="text-xs text-muted-foreground">{t('Visible in this preview')}: {count(productCount)} / {count(data._count.products)}</p>
                  <Button type="button" variant="outline" className="min-h-11" onClick={()=>navigate('supplier-products',{supplierId:data.id!})}>{t('Browse the full supplier catalog')}</Button>
                </div>}
              </TabsContent>
              <TabsContent value="story" className="mt-0 outline-none space-y-3">
                {loading?<Skeleton className="h-28"/>:<PublicCompanyStory raw={data?.storeCustomization?.customSections} company={companyName}/>}
                {!viewedSupplierId&&data?.id&&<Button type="button" variant="outline" onClick={()=>navigate('store-story-about')}>{t('Edit company profile')}</Button>}
              </TabsContent>
              <TabsContent value="featured" className="mt-0 outline-none">
                <section aria-label={t('Featured listings')} className="space-y-3">
                  <h2 className="text-lg font-semibold">{t('Featured listings')}</h2>
                  {loading?<Skeleton className="h-24"/>:data?.featuredReadable===false?<p role="status">{t('This collection could not be read.')}</p>:
                    collection.length?<div className="grid grid-cols-2 gap-3 md:grid-cols-3">{collection.map(item=><PublicListingCard key={item.id} item={item}/>)}</div>:
                    <p className="text-sm text-muted-foreground">{t('This supplier has no published featured listings.')}</p>}
                  {!viewedSupplierId&&data?.id&&<Button type="button" variant="outline" onClick={()=>navigate('store-featured-products')}>{t('Edit featured listings')}</Button>}
                </section>
              </TabsContent>
              <TabsContent value="certifications" className="mt-0 outline-none">
                <div aria-label="Store certifications">
                  {/* Task 96: renders ONLY the server-computed rollup — an empty
                      store shows the honest empty state, an expired document
                      keeps its Expired badge. */}
                  <StorefrontCertifications supplierId={data?.id||viewedSupplierId}/>
                </div>
              </TabsContent>
              <TabsContent value="locations" className="mt-0 outline-none">
                <div aria-label="Store warehouse locations">
                  {/* Task 98: buyers read the ship-from truth; the owner (no
                      supplierId param) manages the full list in the same tab. */}
                  <StorefrontWarehouses ownView={!viewedSupplierId} guestRows={data?.warehouses ?? []} />
                </div>
              </TabsContent>
              <TabsContent value="campaigns" className="mt-0 outline-none">
                <div aria-label="Store campaigns">
                  {/* Task 115: the seller's OWN campaigns — live rows from the
                      real pricing engine (seller-funded discounts that apply
                      at checkout automatically). */}
                  {campaignSupplierId ? (
                    <StorefrontCampaigns supplierId={campaignSupplierId} />
                  ) : (
                    <div className="text-center py-10 text-sm text-gray-500 dark:text-gray-400 dark:text-gray-500">Campaigns load once the store profile resolves.</div>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="reviews" className="mt-0 outline-none">
                <div aria-label="Store buyer reviews">
                  {/* Task 105: the reviews list + write dialog. The server is
                      the eligibility judge (buyer + real order + one per
                      buyer); its refusals surface verbatim. */}
                  <StorefrontReviews
                    supplierId={data?.id || viewedSupplierId}
                    onChanged={fetchStore}
                  />
                </div>
              </TabsContent>
            </div>
          </Tabs>
        </>
      )}

    </div>
  );
};

export default SellerStorefrontPage;
