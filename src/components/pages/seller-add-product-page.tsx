'use client';

/**
 * Seller add-product page (Task 50-a) — REAL product creation against the
 * canonical contract. Fields map 1:1 to prisma `products` (+ child tables);
 * the old payload {title, unitType:'piece', pricingTiers[].price …} never
 * matched the API and every submit died as 400/500. Now:
 *  - payload = productPayloadSchema (name/categoryId/unit/moq/basePrice/…)
 *  - client-side Zod validation mirrors the server (one shared contract lib)
 *  - images/videos upload to /api/uploads/product-media and the returned URLs
 *    are submitted in the contract
 *  - every API error is surfaced verbatim; creation is confirmed by a real 201 or recovery of its recorded receipt
 *  - new products land in the moderation queue (isApproved=false) — the page
 *    says so honestly after creation.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, AlertTriangle, Save } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigationStore } from '@/store/navigation-store';
import { useAuthStore } from '@/store/auth-store';
import { AccountGate } from '@/components/shared/account-gate';
import { parseCatalogInput } from '@/lib/catalog-precision';
import {useWebLocale} from '@/lib/web-locale';
import { productPayloadSchema,type ProductPayload } from '@/lib/product-contract';
import { useListingCreationIntent } from '@/lib/listing-creation-client';
import {
  ProductFormFields,
  EMPTY_PRODUCT_FORM,
  emptyTier,
  flattenApiCategories,
  parseBundleSize,
  parseWeightKg,
  variantDraftHasValue,
  tierDraftHasValue,
  exactVariantTotal,
  uploadAndAttachVideo,
  type ApiCategoryRow,
  type ProductFormState,
  type TierRow,
  type VariantRow,
  type MediaImage,
  type MediaVideo,
  type CategoryOption,
} from '@/components/pages/product-form-fields';


type Reviewed={ownerId:string;reviewRevision:string;supplier:{id:string;companyName:string};categoryPath:{id:string;name:string}[];payload:ProductPayload}
export function SellerAddProductPage(){const owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token);return <AuthoringForm key={JSON.stringify([owner,token])}/>}
function AuthoringForm() {
  const bn=useWebLocale().language==='bn',t=(en:string,b:string)=>bn?b:en
  const [reviewed,setReviewed]=useState<Reviewed|null>(null),[retryChecked,setRetryChecked]=useState(false),[eligible,allow]=useState<'checking'|'granted'|'denied'|'unavailable'>('checking')
  const { goBack, navigate } = useNavigationStore();
  const token = useAuthStore((s) => s.token);
  const creation=useListingCreationIntent();
  // Honesty fix: publishing a product writes to a supplier catalog — guests
  // and non-supplier accounts get an account gate, not a doomed form.
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = useAuthStore((s) => s.user);
  const isAllowedRole = isAuthenticated && user?.userType === 'supplier';
  useEffect(()=>{if(!isAllowedRole)return;const c=new AbortController();allow('checking');fetch('/api/supplier/products/review',{credentials:'include',cache:'no-store',signal:c.signal,headers:token?{Authorization:'Bearer '+token}:{}}).then(async r=>{const j=await r.json();if(!c.signal.aborted)allow(r.ok&&j.data?.ownerId===user?.id?'granted':[401,403].includes(r.status)?'denied':'unavailable')}).catch(()=>{if(!c.signal.aborted)allow('unavailable')});return()=>c.abort()},[isAllowedRole,user?.id,token])
  const [gateLoading, setGateLoading] = useState(true);

  // Deep links can mount before the boot session probe settles.
  useEffect(() => {
    if (isAuthenticated) { setGateLoading(false); return; }
    const t = setTimeout(() => setGateLoading(false), 1500);
    return () => clearTimeout(t);
  }, [isAuthenticated]);

  const [form, setForm] = useState<ProductFormState>(EMPTY_PRODUCT_FORM);
  const [tiers, setTiers] = useState<TierRow[]>([{ minQty: '', maxQty: '', pricePerUnit: '' }]);
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [images, setImages] = useState<MediaImage[]>([]);
  const [videos, setVideos] = useState<MediaVideo[]>([]);

  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [serverIssues, setServerIssues] = useState<Record<string, string[]>>({});
  /**
   * Task 55-c honest partial success: the product row EXISTS but one or more
   * video uploads/attaches failed after creation. The page must say exactly
   * that — never navigate away as if everything succeeded.
   */
  const [createdWithVideoErrors, setCreatedWithVideoErrors] = useState<{ productId: string; failures: string[] } | null>(null);

  const fetchCategories = useCallback(async () => {
    setCategoriesLoading(true);
    try {
      const res = await fetch('/api/categories');
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.data)) {
        setCategories(flattenApiCategories(json.data as ApiCategoryRow[]));
      } else {
        // Honest: leave the list empty; the select explains it.
        setCategories([]);
      }
    } catch {
      setCategories([]);
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const handleFormChange = (patch: Partial<ProductFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setError('');
  };

  const buildPayload = () => {
    const moq = parseCatalogInput(form.moq);
    const maxOrderQty = parseCatalogInput(form.maxOrderQty,2,true);
    const bundleSize = parseBundleSize(form.bundleSize);
    const weightKg = parseWeightKg(form.weightKg);
    const stockQuantity = variants.some(variantDraftHasValue) ? exactVariantTotal(variants) : parseCatalogInput(form.stockQuantity);
    // Task 57-b: '' = platform default (omit); otherwise decimal ≥ 0.
    const stockAlertThreshold = parseCatalogInput(form.stockAlertThreshold,2,true);
    const readyImages = images.filter((img) => img.status === 'ready');

    return {
      name: form.name.trim(),
      ...(form.specifications!==undefined?{specifications:form.specifications.map(x=>({...x,specName:x.specName.trim(),specValue:x.specValue.trim()}))}:{}),
      categoryId: form.categoryId,
      description: form.description.trim(),
      ...(form.brand.trim() ? { brand: form.brand.trim() } : {}),
      ...(form.sku.trim() ? { sku: form.sku.trim() } : {}),
      unit: form.unit,
      bundleSize,
      // Task 95: per-unit weight for the checkout quote rail (null = un-quoted).
      weightKg,
      moq,
      ...(maxOrderQty !== null ? { maxOrderQty } : { maxOrderQty: null }),
      basePrice: parseCatalogInput(form.basePrice),
      currency: 'BDT' as const,
      stockQuantity,
      stockAlertThreshold,
      isCustomizable: form.isCustomizable,
      thumbnailUrl: readyImages.length > 0 ? readyImages[0].url : null,
      images: readyImages.map((img, index) => ({ imageUrl: img.url, sortOrder: index })),
      // Task 55-c: only rows that already carry an uploaded URL go in the
      // payload; picked-file rows attach via /api/upload/video after create.
      // Task 67-c: every row carries its FORM index as sortOrder so payload
      // rows and post-write file attaches land in the seller's exact order.
      videos: videos
        .map((v, idx) => ({ v, idx }))
        .filter(({ v }) => v.url !== '' && v.status === 'ready')
        .map(({ v, idx }) => ({
          url: v.url,
          sortOrder: idx,
          ...(v.title.trim() ? { title: v.title.trim() } : {}),
        })),
      variants: variants
        .filter(variantDraftHasValue)
        .map((v) => ({
          variantName: v.variantName.trim(),
          variantValue: v.variantValue.trim(),
          ...(v.sku.trim() ? { sku: v.sku.trim() } : {}),
          stockQuantity: parseCatalogInput(v.stockQuantity),
          ...(v.priceOverride.trim() ? { priceOverride: parseCatalogInput(v.priceOverride) } : { priceOverride: null }),
        })),
      priceTiers: tiers
        .filter(tierDraftHasValue)
        .map((t) => ({
          minQty: parseCatalogInput(t.minQty),
          ...(t.maxQty.trim() !== '' ? { maxQty: parseCatalogInput(t.maxQty) } : { maxQty: null }),
          pricePerUnit: parseCatalogInput(t.pricePerUnit),
        })),
    };
  };

  /** Task 55-c + 67-b: attach every picked FILE video after the product write.
   *  External https:// links do NOT go through here — they ride the create
   *  payload itself (transactional, sortOrder = form index), so attaching
   *  them again here would create duplicates (the exact bug the browser QA
   *  caught on the first Task 67 run). Task 67-c: each file attaches with its
   *  FORM index so mixed file+link rows keep the seller's exact order. */
  const attachPendingVideos = async (productId: string): Promise<string[]> => {
    const failures: string[] = [];
    for (let idx = 0; idx < videos.length; idx++) {
      const file = videos[idx].file;
      if (!file || videos[idx].status === 'error') continue;
      const result = await uploadAndAttachVideo(productId, file, videos[idx].title, idx, token);
      if (!result.ok && result.error) failures.push(`${videos[idx].fileName}: ${result.error}`);
    }
    return failures;
  };

  const preview=async(payload:ProductPayload)=>{setLoading(true);setError('');try{const r=await fetch('/api/supplier/products/review',{method:'POST',credentials:'include',cache:'no-store',headers:{'Content-Type':'application/json',...token?{Authorization:'Bearer '+token}:{}},body:JSON.stringify(payload)}),j=await r.json();if(!r.ok||j.data?.ownerId!==user?.id||!j.data.reviewRevision||!j.data.payload){setServerIssues(j.issues??{});throw Error(j.code||'REVIEW_UNAVAILABLE')}setReviewed(j.data)}catch(e){setError((e as Error).message)}finally{setLoading(false)}}
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || creation.busy || creation.record) return;

    const uploadingCount = images.filter((i) => i.status === 'uploading').length;
    if (uploadingCount > 0) {
      toast.error('Wait for all image uploads to finish before publishing.');
      return;
    }
    if(images.some(i=>i.status==='error')){
      const message='Remove or retry each failed image upload before publishing this listing.'
      setError(message);toast.error(message);return
    }

    const payload = buildPayload();
    const parsed = productPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      const flattened = parsed.error.flatten();
      const firstFieldIssue = Object.values(flattened.fieldErrors)[0]?.[0];
      const message = flattened.formErrors[0] ?? firstFieldIssue ?? 'Please fix the highlighted fields.';
      setError(message);
      setServerIssues(flattened.fieldErrors as Record<string, string[]>);
      toast.error(message);
      return;
    }

    await preview(parsed.data)
  }
  const fileReviewed=async()=>{
    if(!reviewed||loading||creation.busy)return
    const chosen=reviewed;setLoading(true);setReviewed(null)
    setError('');setServerIssues({});setCreatedWithVideoErrors(null);
    try {
      const result=await creation.submit(chosen.payload,chosen.reviewRevision)
      if(!result.ok||!result.productId){
        setError(result.message);if(result.issues)setServerIssues(result.issues)
        toast.error(result.message);return
      }
      const productId=result.productId
      // A replay confirms a listing already exists. Never re-attach deferred
      // files by guessing which earlier video operations finished.
      if(result.replayed){toast.success(result.message);return}
      // Task 55-c two-step video attach — AFTER the product exists. A failure
      // here never un-creates the product: surface exactly what happened.
      let failures:string[]=[]
      try{failures=await attachPendingVideos(productId)}catch{failures=['Video attachment outcome is not confirmed. Review the existing listing before retrying any video.']}
      if (failures.length > 0) {
        setCreatedWithVideoErrors({ productId, failures });
        toast.success('Product created');
        toast.error('Video upload/attach failed — the product still exists.');
        return; // stay on the page with the honest partial-success panel
      }

      toast.success(result.message || 'Product created');
      navigate('product-listings-manager');
    } catch {
      const message = 'Listing creation outcome is not confirmed. Recover the original listing before starting another.';
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const recoverListing=async()=>{
    if(loading||creation.busy)return
    setLoading(true);setError('')
    try{const result=await creation.recover();setRetryChecked(result.status===404);if(result.ok)toast.success(result.message);else{setError(result.message);toast.error(result.message)}}finally{setLoading(false)}
  }
  const startAnotherListing=async()=>{
    if(loading||creation.busy)return
    if(!await creation.startAnother()){toast.error('Review the recorded listing before starting another.');return}
    setRetryChecked(false);setReviewed(null);setForm(EMPTY_PRODUCT_FORM);setTiers([emptyTier()]);setVariants([]);setImages([]);setVideos([])
    setError('');setServerIssues({});setCreatedWithVideoErrors(null)
  }

  if (!gateLoading && !isAuthenticated) {
    return (
      <AccountGate
        title="Seller sign-in required"
        message="Sign in as an approved supplier to prepare a private listing for marketplace moderation."
      />
    );
  }
  if (isAuthenticated && user && !isAllowedRole) {
    return (
      <AccountGate
        title="Supplier accounts only"
        message={`Adding products belongs to supplier accounts — you are signed in as a ${user.userType}.`}
        showBecomeSupplier
      />
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-20 md:pb-8"
    >
      <div className="md:hidden sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={goBack} aria-label="Go back" className="min-h-11 min-w-11 p-2 hover:bg-gray-100 dark:hover:bg-gray-800 dark:bg-gray-900 rounded-full flex items-center justify-center">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">Add New Product</h1>
        </div>
      </div>

      <div className="p-4 max-w-3xl mx-auto space-y-6 md:p-6 md:pt-6">
        <h1 className="hidden md:block text-2xl font-bold text-gray-900 dark:text-gray-100">Add New Product</h1>
        {creation.storageError&&<p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{creation.storageError}</p>}
        {creation.record?.status==='pending'&&(
          <section role="status" className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            <p className="text-sm font-medium">Unconfirmed listing: {creation.record.payload.name}</p>
            <p className="text-sm">Recover the exact original submission, not a new copy. Its recorded media links are retained; deferred video files can be attached from the existing listing after recovery.</p>
            <button data-recover-listing type="button" onClick={()=>void recoverListing()} disabled={loading||creation.busy} className="min-h-11 rounded-lg bg-amber-800 px-4 font-medium text-white disabled:opacity-60">{loading||creation.busy?'Checking listing…':'Recover previous listing'}</button>
          </section>
        )}
        {creation.record?.status==='confirmed'&&(
          <section data-listing-original-confirmed role="status" className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
            <p className="text-sm font-semibold">Listing already created: {creation.record.productName}</p>
            <p className="text-sm">Open your listings to review its current moderation state and media. Attach any deferred video files to that listing instead of publishing it again.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={()=>navigate('product-listings-manager')} disabled={loading} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">Open my listings</button>
              <button type="button" onClick={()=>void startAnotherListing()} disabled={loading||creation.busy} className="min-h-11 rounded-lg border border-emerald-700 px-4 text-sm font-medium disabled:opacity-60">Start another listing</button>
            </div>
          </section>
        )}


        {error && (
          <div className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 flex items-start gap-2" role="alert">
            <AlertTriangle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
            <div className="text-sm text-red-700">
              {error}
              {(error.includes('Authentication') || error.includes('sign in')) && (
                <button
                  type="button"
                  onClick={() => navigate('login')}
                  className="block mt-2 min-h-11 px-4 bg-red-600 text-white rounded-lg text-sm font-medium"
                >
                  Sign in
                </button>
              )}
            </div>
          </div>
        )}

        {createdWithVideoErrors && (
          <div className="space-y-2" role="alert">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-800">
              ✓ Product created — it is pending admin review before buyers can see it.
            </div>
            <div className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 text-sm text-red-700">
              <p className="font-medium">Video upload/attach failed — the product STILL EXISTS:</p>
              <ul className="list-disc ml-5 mt-1 space-y-0.5">
                {createdWithVideoErrors.failures.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
              <p className="mt-1">You can attach the video from the edit page of this listing.</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('product-listings-manager')}
              className="min-h-11 px-4 bg-primary text-white rounded-lg text-sm font-medium"
            >
              Go to my listings
            </button>
          </div>
        )}

        {eligible!=='granted'&&<p role="status" data-authoring-gate={eligible} className="rounded-lg border p-4">{eligible==='checking'?t('Checking marketplace approval…','মার্কেটপ্লেস অনুমোদন যাচাই হচ্ছে…'):eligible==='denied'?t('An active, approved supplier account is required to submit a listing.','পণ্য জমা দিতে সক্রিয়, অনুমোদিত সরবরাহকারী অ্যাকাউন্ট প্রয়োজন।'):t('Approval could not be confirmed. Reload to check again.','অনুমোদন নিশ্চিত করা যায়নি। আবার দেখতে পৃষ্ঠা লোড করুন।')}</p>}
        {retryChecked&&creation.record?.status==='pending'&&!reviewed&&eligible==='granted'&&<button data-review-same-listing className="rounded border p-3" onClick={()=>{if(creation.record?.status==='pending')void preview(creation.record.payload)}}>{t('Review the same saved filing','একই সংরক্ষিত আবেদন পর্যালোচনা')}</button>}
        {reviewed&&<section data-approved-listing-review className="min-w-0 space-y-3 rounded-xl border bg-background p-4 [overflow-wrap:anywhere]"><h2 className="font-bold">{t('Review your listing','পণ্য জমার আগে পর্যালোচনা')}</h2><p>{reviewed.supplier.companyName} · {reviewed.categoryPath.map(x=>x.name).join(' › ')}</p><strong>{reviewed.payload.name}</strong><p>{reviewed.payload.description}</p>{reviewed.payload.specifications?.map((v,i)=><p key={i} data-proposed-spec>{v.specName}: {v.specValue}</p>)}<p>{t('Price per purchasable unit','ক্রয়যোগ্য এককের দাম')}: ৳{reviewed.payload.basePrice} / {reviewed.payload.bundleSize??1} {reviewed.payload.unit} · MOQ {reviewed.payload.moq} · {t('Stock','মজুত')} {reviewed.payload.stockQuantity}</p>{reviewed.payload.sku&&<p>SKU: {reviewed.payload.sku}</p>}{reviewed.payload.variants?.map((v,i)=><p key={i}>{v.variantName}: {v.variantValue} · {v.sku??'—'} · {t('Stock','মজুত')} {v.stockQuantity} · ৳{v.priceOverride??reviewed.payload.basePrice}</p>)}{reviewed.payload.priceTiers.map((x,i)=><p key={i}>{x.minQty} – {x.maxQty??'…'}: ৳{x.pricePerUnit}</p>)}<p>{t('This submits a listing for marketplace review. Buyers cannot see it yet.','এটি মার্কেটপ্লেসের পর্যালোচনায় জমা হবে। ক্রেতারা এখনো পণ্যটি দেখতে পাবেন না।')}</p><details><summary>{t('All submitted terms and media','জমা দেওয়ার সব শর্ত ও মিডিয়া')}</summary><pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(reviewed.payload,null,2)}</pre></details><div className="flex flex-wrap gap-2"><button data-file-reviewed-listing type="button" disabled={loading||creation.busy} className="min-h-11 rounded-lg bg-primary p-2 text-white" onClick={()=>void fileReviewed()}>{t('Submit for moderation','পর্যালোচনায় জমা দিন')}</button><button type="button" className="min-h-11 rounded-lg border p-2" onClick={()=>setReviewed(null)}>{t('Back to draft','খসড়ায় ফিরুন')}</button></div></section>}
        {!creation.record&&!reviewed&&eligible==='granted'&& <form onSubmit={handleSubmit} className="space-y-6">
          <ProductFormFields
            form={form}
            onFormChange={handleFormChange}
            tiers={tiers}
            onTiersChange={setTiers}
            variants={variants}
            onVariantsChange={setVariants}
            images={images}
            onImagesChange={setImages}
            videos={videos}
            onVideosChange={setVideos}
            categories={categories}
            categoriesLoading={categoriesLoading}
            serverIssues={serverIssues}
          />

          <button
            type="submit"
            disabled={loading||creation.busy||!!creation.record}
            data-preview-listing className="w-full min-h-11 bg-primary text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors disabled:opacity-60"
          >
            {loading ? t('Checking…','দেখা হচ্ছে…') : (
              <>
                <Save className="w-5 h-5" />
                {t('Review listing','পণ্য পর্যালোচনা')}
              </>
            )}
          </button>
          <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 text-center -mt-2">
            New listings go to the moderation queue — an admin approves them before buyers can see them.
          </p>
        </form>}
      </div>
    </motion.div>
  );
}

export default SellerAddProductPage;
