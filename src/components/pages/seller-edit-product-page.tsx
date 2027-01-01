'use client';

/**
 * Seller edit-product page (Task 50-a) — REAL hydration + REAL update.
 * The old page read title/unitType off the raw API row (fields that don't
 * exist) so it hydrated blank, and PATCHed the renamed keys straight back.
 * Now it hydrates from the canonical GET shape (name/unit/priceTiers[].pricePerUnit/
 * images[].imageUrl/…) and PATCHes the full canonical contract via the shared
 * form; every API error is surfaced verbatim and navigation happens only on a
 * real 200.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, AlertTriangle, Save, BellRing } from 'lucide-react';
import { toast } from 'sonner';
import { ProductCertifications } from '@/components/product/product-certifications';
import { useNavigationStore } from '@/store/navigation-store';
import { useAuthStore } from '@/store/auth-store';
import {useWebLocale} from '@/lib/web-locale';
import { parseCatalogInput } from '@/lib/catalog-precision';
import { productPayloadSchema } from '@/lib/product-contract';
import {
  ProductFormFields,
  emptyTier,
  flattenApiCategories,
  parseBundleSize,
  parseWeightKg,
  variantDraftHasValue,
  tierDraftHasValue,
  exactVariantTotal,
  uploadAndAttachVideo,
  isPendingExternalVideo,
  type ApiCategoryRow,
  type ProductFormState,
  type TierRow,
  type VariantRow,
  type MediaImage,
  type MediaVideo,
  type CategoryOption,
} from '@/components/pages/product-form-fields';

interface ApiProduct {
  id: string;
  inventoryRevision: number;
  updatedAt: string;
  name: string;
  categoryId: string;
  description: string;
  brand: string | null;
  sku: string | null;
  unit: string;
  bundleSize: number | null;
  weightKg: number | null;
  moq: number;
  maxOrderQty: number | null;
  basePrice: number;
  stockQuantity: number;
  stockAlertThreshold: number | null;
  isCustomizable: boolean;
  isActive: boolean;
  isApproved: boolean;
  specifications?:Array<{id:string;specName:string;specValue:string;sortOrder:number}>;
  images: Array<{ imageUrl: string; sortOrder: number }>;
  videos: Array<{ id: string; videoUrl: string; title: string | null; sortOrder: number }>;
  variants: Array<{
    id: string;
    variantName: string;
    variantValue: string;
    sku: string | null;
    stockQuantity: number;
    priceOverride: number | null;
  }>;
  priceTiers: Array<{ id:string; minQty: number; maxQty: number | null; pricePerUnit: number }>;
}


type EditReview={specificationChanges?:{changes:{prior:null|{specName:string;specValue:string};proposed:{specName:string;specValue:string}}[];removedIds:string[]};ownerId:string;productId:string;reviewRevision:string;supplier:{companyName:string};categoryPath:{name:string}[];tierChanges:{existingId:string|null;prior:null|{minQty:number;maxQty:number|null;pricePerUnit:number};proposed:{minQty:number;maxQty:number|null;pricePerUnit:number}}[];removedTierIds:string[];removedVariantIds:string[]}
export function SellerEditProductPage(){const id=useNavigationStore(s=>s.pageParams.productId||s.pageParams.id||''),owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token);return <ScopedSellerEdit key={JSON.stringify([id,owner,token])}/>}
function ScopedSellerEdit() {
  const { goBack, navigate, pageParams } = useNavigationStore();
  const token = useAuthStore((s) => s.token);
  const productId = typeof pageParams?.productId === 'string' ? pageParams.productId : (typeof pageParams?.id === 'string' ? pageParams.id : '');

  const owner=useAuthStore(s=>s.isAuthenticated?s.user?.id:null),bn=useWebLocale().language==='bn',t=(en:string,b:string)=>bn?b:en
  const storage='zylod:listing-edit:'+JSON.stringify([owner,productId]),authHeaders:Record<string,string>=token?{Authorization:'Bearer '+token}:{}
  const [review,setReview]=useState<{wire:EditReview;body:Record<string,unknown>}|null>(null),[pending,P]=useState<string|null>(null),[original,O]=useState<{name:string;recordedAt:string}|null>(null),[absent,A]=useState(false),reuse=React.useRef<string|null>(null),live=React.useRef(true)
  useEffect(()=>{live.current=true;try{P(sessionStorage.getItem(storage))}catch{}return()=>{live.current=false}},[storage])
  const [fetching, setFetching] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [editVersion,setEditVersion]=useState<{productId:string;revision:number;updatedAt:string}|null>(null);
  const [moderation, setModeration] = useState<{ isActive: boolean; isApproved: boolean } | null>(null);

  const [form, setForm] = useState<ProductFormState>({
    name: '',
    categoryId: '',
    brand: '',
    sku: '',
    description: '',
    unit: 'pcs',
    bundleSize: '',
    weightKg: '',
    moq: '',
    maxOrderQty: '',
    basePrice: '',
    stockQuantity: '',
    stockAlertThreshold: '',
    isCustomizable: false,
    isActive: true,
  });
  const [tiers, setTiers] = useState<TierRow[]>([]);
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [images, setImages] = useState<MediaImage[]>([]);
  const [videos, setVideos] = useState<MediaVideo[]>([]);

  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [serverIssues, setServerIssues] = useState<Record<string, string[]>>({});
  /**
   * Task 55-c honest partial success: the product update SUCCEEDED but a
   * video upload/attach failed afterwards — surfaced verbatim, never faked.
   */
  const [videoAttachErrors, setVideoAttachErrors] = useState<string[] | null>(null);
  const [deletingVideoId, setDeletingVideoId] = useState<string | null>(null);

  const fetchCategories = useCallback(async () => {
    setCategoriesLoading(true);
    try {
      const res = await fetch('/api/categories');
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.data)) {
        setCategories(flattenApiCategories(json.data as ApiCategoryRow[]));
      } else {
        setCategories([]);
      }
    } catch {
      setCategories([]);
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  const fetchProduct = useCallback(async () => {
    if (!productId) {
      setFetchError('No product was selected to edit.');
      setFetching(false);
      return;
    }
    setFetching(true);
    setFetchError('');
    try {
      const res = await fetch(`/api/supplier/products/${encodeURIComponent(productId)}/reviewed`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) {
        setNeedsAuth(true);
        setFetchError(json?.error || 'Sign in as the listing owner to edit this product.');
        return;
      }
      if (res.status === 404) {
        setNotFound(true);
        setFetchError('Product not found — it may have been removed, or it belongs to another seller.');
        return;
      }
      if(!live.current)return;
      if (!res.ok || !json?.success || json.data?.ownerId!==owner || json.data?.product?.id!==productId) {
        setFetchError(json?.error || `Failed to load the product (HTTP ${res.status})`);
        return;
      }
      const p = json.data.product as ApiProduct;
      setEditVersion({productId:p.id,revision:p.inventoryRevision,updatedAt:p.updatedAt});
      setModeration({ isActive: p.isActive, isApproved: p.isApproved });
      setForm({
        name: p.name ?? '',
        categoryId: p.categoryId ?? '',
        ...(p.specifications?{specifications:p.specifications.map(x=>({id:x.id,specName:x.specName,specValue:x.specValue}))}:{}),
        brand: p.brand ?? '',
        sku: p.sku ?? '',
        description: p.description ?? '',
        unit: (p.unit as ProductFormState['unit']) || 'pcs',
        bundleSize: p.bundleSize == null ? '' : String(p.bundleSize),
        weightKg: p.weightKg == null ? '' : String(p.weightKg),
        moq: String(p.moq ?? ''),
        maxOrderQty: p.maxOrderQty == null ? '' : String(p.maxOrderQty),
        basePrice: String(p.basePrice ?? ''),
        stockQuantity: String(p.stockQuantity ?? ''),
        stockAlertThreshold: p.stockAlertThreshold == null ? '' : String(p.stockAlertThreshold),
        isCustomizable: Boolean(p.isCustomizable),
        isActive: Boolean(p.isActive),
      });
      setTiers(
        (p.priceTiers ?? []).map((t) => ({
          id:t.id,
          minQty: String(t.minQty),
          maxQty: t.maxQty == null ? '' : String(t.maxQty),
          pricePerUnit: String(t.pricePerUnit),
        }))
      );
      if ((p.priceTiers ?? []).length === 0) setTiers([emptyTier()]);
      setVariants(
        (p.variants ?? []).map((v) => ({
          id: v.id,
          variantName: v.variantName,
          variantValue: v.variantValue,
          sku: v.sku ?? '',
          stockQuantity: String(v.stockQuantity),
          priceOverride: v.priceOverride == null ? '' : String(v.priceOverride),
        }))
      );
      setImages(
        (p.images ?? [])
          .slice()
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((img) => ({ url: img.imageUrl, fileName: `image-${img.sortOrder}`, status: 'ready' as const }))
      );
      setVideos(
        (p.videos ?? [])
          .slice()
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((v) => ({
            url: v.videoUrl,
            title: v.title ?? '',
            fileName: 'video',
            status: 'ready' as const,
            remoteId: v.id,
          }))
      );
    } catch {
      setFetchError('Network error while loading the product. Check your connection and retry.');
    } finally {
      setFetching(false);
    }
  }, [productId, token,owner]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  useEffect(() => {
    fetchProduct();
  }, [fetchProduct]);

  /* Task 63-b: demand signal at the point of restocking — how many buyers
     hold an ACTIVE back-in-stock watch on THIS product. Real number from
     GET /api/seller/stock-watches; null = not fetched / no row. */
  const [watchers, setWatchers] = useState<number | null>(null);
  useEffect(() => {
    if (!productId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/seller/stock-watches', { credentials: 'include' });
        const json = await res.json().catch(() => null);
        if (!cancelled && res.ok && json?.success) {
          const row = (json.data || []).find((r: { productId: string }) => r.productId === productId);
          setWatchers(row ? row.watchers : 0);
        }
      } catch {
        // demand chip is a courtesy rail — never blocks editing
      }
    })();
    return () => { cancelled = true; };
  }, [productId]);

  const buildPayload = () => {
    const moq = parseCatalogInput(form.moq);
    const maxOrderQty = parseCatalogInput(form.maxOrderQty,2,true);
    const bundleSize = parseBundleSize(form.bundleSize);
    const weightKg = parseWeightKg(form.weightKg);
    const readyImages = images.filter((img) => img.status === 'ready');
    return {
      ...(editVersion?.productId===productId?{expectedInventoryRevision:editVersion.revision,expectedUpdatedAt:editVersion.updatedAt}:{}),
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
      stockQuantity: variants.some(variantDraftHasValue) ? exactVariantTotal(variants) : parseCatalogInput(form.stockQuantity),
      // Task 57-b: '' = platform default (null); otherwise decimal ≥ 0.
      stockAlertThreshold: parseCatalogInput(form.stockAlertThreshold,2,true),
      isCustomizable: form.isCustomizable,
      thumbnailUrl: readyImages.length > 0 ? readyImages[0].url : null,
      images: readyImages.map((img, index) => ({ imageUrl: img.url, sortOrder: index })),
      // Existing video rows survive the PATCH full-replace via the payload;
      // picked-file rows attach via /api/upload/video right AFTER the PATCH.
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
          ...(v.id?{id:v.id}:{}),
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
      isActive: form.isActive,
    };
  };

  /** Task 55-c + 67-b: attach every picked FILE video after the PATCH.
   *  External https:// links do NOT go through here — they ride the PATCH
   *  payload itself (full-replace recreates them transactionally), so
   *  attaching them again here would create duplicates (the exact bug the
   *  browser QA caught on the first run). Task 67-c: each file attaches with
   *  its FORM index so mixed file+link rows keep the seller's exact order. */
  const attachPendingVideos = async (pid: string): Promise<string[]> => {
    const failures: string[] = [];
    for (let idx = 0; idx < videos.length; idx++) {
      const file = videos[idx].file;
      if (!file || videos[idx].status === 'error') continue;
      const result = await uploadAndAttachVideo(pid, file, videos[idx].title, idx, token);
      if (!result.ok && result.error) failures.push(`${videos[idx].fileName}: ${result.error}`);
    }
    return failures;
  };

  /** Task 55-c: real DELETE for hydrated rows; pending (never-uploaded) rows just drop locally. */
  const handleVideoRowDelete = async (video: MediaVideo, index: number) => {
    if (!video.remoteId || !productId) {
      setVideos((prev) => prev.filter((_, i) => i !== index));
      return;
    }
    if (deletingVideoId) return;
    setDeletingVideoId(video.remoteId);
    setError('');
    try {
      const res = await fetch(`/api/supplier/products/${productId}/videos/${video.remoteId}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const message = json?.error || `Video removal failed (HTTP ${res.status})`;
        setError(message);
        toast.error(message);
        return;
      }
      toast.success('Video removed from the product');
      // Re-hydrate from the server (row deleted + file unlinked there) but
      // keep any picked-but-not-yet-attached files AND pasted-but-not-yet-
      // attached external links (Task 67-b) in the form.
      const pendingUnattached = videos.filter((v) => v.file || isPendingExternalVideo(v));
      await fetchProduct();
      if (pendingUnattached.length > 0) {
        setVideos((prev) => [
          ...prev.filter((v) => v.file || isPendingExternalVideo(v)),
          ...pendingUnattached,
        ]);
      }
    } catch {
      const message = 'Network error while removing the video. Check your connection and retry.';
      setError(message);
      toast.error(message);
    } finally {
      setDeletingVideoId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !productId) return;
    if(editVersion?.productId!==productId){setError('Reload the current listing before saving its quantities or options.');return;}

    const uploadingCount = images.filter((i) => i.status === 'uploading').length;
    if (uploadingCount > 0) {
      toast.error('Wait for all image uploads to finish before saving.');
      return;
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

    setLoading(true);
    setError('');
    setServerIssues({});
    setVideoAttachErrors(null);
    try {
      const submittedTiers=tiers.filter(tierDraftHasValue),body={...parsed.data,priceTiers:parsed.data.priceTiers.map((v,i)=>({...v,...submittedTiers[i]?.id?{id:submittedTiers[i].id}:{}})),isActive:form.isActive}
      const res=await fetch(`/api/supplier/products/${encodeURIComponent(productId)}/reviewed`,{method:'POST',credentials:'include',cache:'no-store',headers:{...authHeaders,'Content-Type':'application/json'},body:JSON.stringify(body)}),j=await res.json()
      if(!live.current)return;if(!res.ok||j.data?.ownerId!==owner||j.data?.productId!==productId||!j.data?.reviewRevision)throw Error(j.code||'EDIT_REVIEW_UNAVAILABLE');setReview({wire:j.data,body})
    }catch(e){if(live.current)setError((e as Error).message)}finally{if(live.current)setLoading(false)}
  }
  async function confirmEdit(){if(!review||loading||pending)return;const chosen=review,k=reuse.current??crypto.randomUUID();setLoading(true);setError('');O(null);A(false)
    try{sessionStorage.setItem(storage,k);if(sessionStorage.getItem(storage)!==k)throw Error('EDIT_KEY_STORAGE_UNAVAILABLE');P(k);setReview(null)
      const res=await fetch(`/api/supplier/products/${encodeURIComponent(productId)}/reviewed`,{method:'PATCH',credentials:'include',cache:'no-store',headers:{...authHeaders,'Content-Type':'application/json','Idempotency-Key':k,'X-Listing-Review':chosen.wire.reviewRevision},body:JSON.stringify(chosen.body)}),json=await res.json();if(!live.current)return
      if(!res.ok||!json.success||json.data?.id!==productId){if(['SUPPLIER_APPROVAL_REQUIRED','EDIT_REVIEW_CHANGED','PRODUCT_EDIT_STALE','PRODUCT_TIER_CHANGED','PRODUCT_VARIANT_CHANGED','CATEGORY_NOT_AVAILABLE'].includes(json.code)){sessionStorage.removeItem(storage);P(null);reuse.current=null;void fetchProduct()}throw Error(json.code||'EDIT_UNCONFIRMED')}
      sessionStorage.removeItem(storage);P(null);reuse.current=null;
      const saved=json.data as ApiProduct;
      setEditVersion({productId:saved.id,revision:saved.inventoryRevision,updatedAt:saved.updatedAt});
      setTiers(saved.priceTiers.length?saved.priceTiers.map(t=>({id:t.id,minQty:String(t.minQty),maxQty:t.maxQty==null?'':String(t.maxQty),pricePerUnit:String(t.pricePerUnit)})):[emptyTier()]);
      setVariants(saved.variants.map(v=>({id:v.id,variantName:v.variantName,variantValue:v.variantValue,sku:v.sku??'',stockQuantity:String(v.stockQuantity),priceOverride:v.priceOverride==null?'':String(v.priceOverride)})));

      // Task 55-c two-step video attach — AFTER the PATCH succeeded. A
      // failure here never un-updates the product: surface it verbatim.
      const failures = await attachPendingVideos(productId);
      if (failures.length > 0) {
        setVideoAttachErrors(failures);
        toast.success('Product updated');
        toast.error('Video upload/attach failed — the product update was saved.');
        return; // stay on the page with the honest partial-success panel
      }

      toast.success(json.message || 'Product updated');
      setModeration((prev) => (prev ? { ...prev, isActive: form.isActive } : prev));
      goBack();
    } catch {
      const message = t('Edit not confirmed. Read the original before submitting anything again.','পরিবর্তন নিশ্চিত হয়নি। আবার জমার আগে মূল রেকর্ড দেখুন।');
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  async function readOriginal(){if(!pending||loading)return;setLoading(true);setError('');try{const res=await fetch(`/api/supplier/products/${encodeURIComponent(productId)}/reviewed/receipt`,{credentials:'include',cache:'no-store',headers:{...authHeaders,'Idempotency-Key':pending}}),j=await res.json();if(!live.current)return;if(res.status===404&&j.code==='EDIT_ORIGINAL_NOT_FOUND'){A(true);setError(t('No original was found. A later response is still possible.','মূল রেকর্ড পাওয়া যায়নি। ফল পরে আসতে পারে।'));return}if(!res.ok||j.data?.ownerId!==owner||j.data?.productId!==productId||j.data?.product?.id!==productId)throw Error(j.code||'EDIT_UNCONFIRMED');O({name:j.data.product.name,recordedAt:j.data.recordedAt});A(false)}catch(e){if(live.current)setError((e as Error).message)}finally{if(live.current)setLoading(false)}}
  if(pending)return <section className="mx-auto max-w-xl space-y-3 p-4 [overflow-wrap:anywhere]" data-pending-listing-edit><h1 className="font-bold">{t('Original listing edit','পণ্যের মূল পরিবর্তন')}</h1><p>{t('Checking an original cannot change the listing or resubmit video files.','মূল রেকর্ড দেখা পণ্য পরিবর্তন বা ভিডিও পুনরায় জমা দেয় না।')}</p>{!original&&<button data-recover-listing-edit className="min-h-11 rounded border p-2" disabled={loading} onClick={()=>void readOriginal()}>{t('Read original edit','মূল পরিবর্তন দেখুন')}</button>}{original&&<p data-original-listing-edit role="status">{original.name} · {new Date(original.recordedAt).toLocaleString(bn?'bn-BD':'en-BD',{timeZone:'Asia/Dhaka'})}</p>}{error&&<p role="alert">{error}</p>}{(absent||original)&&<button data-reopen-edited-listing className="min-h-11 rounded border p-2" onClick={()=>{reuse.current=original?null:pending;sessionStorage.removeItem(storage);O(null);P(null);setError('');A(false);void fetchProduct()}}>{t('Review current listing','বর্তমান পণ্য পর্যালোচনা')}</button>}</section>
  if (fetching) {
    return <PageLoader />;
  }

  if (notFound || needsAuth || fetchError) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-20 md:pb-8"
      >
        <div className="md:hidden sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-3 flex items-center gap-3">
          <button onClick={goBack} aria-label="Go back" className="min-h-11 min-w-11 p-2 hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 rounded-full flex items-center justify-center">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">Edit Product</h1>
        </div>
        <div className="p-4 max-w-3xl mx-auto md:p-6 md:pt-10">
          <div className="bg-white dark:bg-gray-900 p-6 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm text-center space-y-4">
            <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="text-sm text-gray-700 dark:text-gray-300">{fetchError}</p>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              <button
                type="button"
                onClick={() => navigate('login')}
                className="min-h-11 px-4 bg-primary text-white rounded-lg text-sm font-medium"
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={fetchProduct}
                className="min-h-11 px-4 border border-gray-300 text-gray-700 dark:text-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800"
              >
                Retry
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-20 md:pb-8"
    >
      <div className="md:hidden sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-3 flex items-center gap-3">
        <button onClick={goBack} aria-label="Go back" className="min-h-11 min-w-11 p-2 hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 rounded-full flex items-center justify-center">
          <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
        </button>
        <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">Edit Product</h1>
      </div>

      <div className="p-4 max-w-3xl mx-auto space-y-6 md:p-6 md:pt-6">
        <div className="hidden md:flex items-center justify-between">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Edit Product</h1>
          {moderation && (
            <span
              className={`text-xs px-2 py-1 rounded-full font-medium border ${
                !moderation.isApproved && moderation.isActive
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : moderation.isApproved && moderation.isActive
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-50 dark:bg-background text-slate-600 dark:text-neutral-400 border-slate-200 dark:border-neutral-800'
              }`}
            >
              {!moderation.isApproved && moderation.isActive
                ? t('Not approved','অনুমোদিত নয়')
                : moderation.isApproved && moderation.isActive
                  ? 'Approved'
                  : 'Hidden'}
            </span>
          )}
        </div>

        {moderation && !moderation.isApproved && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
            {t('This product has no current publication approval. It is not visible to buyers.','এই পণ্য বর্তমানে প্রকাশের জন্য অনুমোদিত নয়। ক্রেতারা এটি দেখতে পাবেন না।')}
          </p>
        )}

        {watchers !== null && watchers > 0 && (
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3" role="status">
            <BellRing className="w-4 h-4 text-amber-600 mt-0.5 shrink-0 animate-pulse" />
            <p className="text-sm text-amber-800">
              <span className="font-semibold">{watchers} buyer{watchers !== 1 ? 's' : ''} waiting</span> for this product to come back in stock — saving a higher stock quantity notifies them instantly.
            </p>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 flex items-start gap-2" role="alert">
            <AlertTriangle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
            <p className="text-sm text-red-700">{error}</p>
          </div>
        )}

        {videoAttachErrors && (
          <div className="space-y-2" role="alert">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-800">
              ✓ Product updated and saved.
            </div>
            <div className="bg-red-50 border border-red-100 rounded-xl px-4 py-3 text-sm text-red-700">
              <p className="font-medium">Video upload/attach failed — the product update WAS saved:</p>
              <ul className="list-disc ml-5 mt-1 space-y-0.5">
                {videoAttachErrors.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {review&&<section data-exact-edit-review className="min-w-0 space-y-3 rounded-lg border p-3 [overflow-wrap:anywhere]"><h2 className="font-bold">{t('Review listing changes','পণ্যের পরিবর্তন পর্যালোচনা')}</h2><p>{review.wire.supplier.companyName} · {review.wire.categoryPath.map(c=>c.name).join(' › ')}</p><strong>{String(review.body.name)}</strong>{review.wire.specificationChanges&&<div data-edit-specs-summary>{review.wire.specificationChanges.changes.map((x,i)=><p key={i}>{x.prior&&<>{x.prior.specName}: {x.prior.specValue} → </>}{x.proposed.specName}: {x.proposed.specValue}</p>)}{review.wire.specificationChanges.removedIds.map(id=><p key={id}>{t('Remove specification','বিবরণ সরানো হবে')}: {id}</p>)}</div>}<p>{t('Historical orders stay unchanged.','আগের অর্ডার অপরিবর্তিত থাকবে।')}</p>{review.wire.tierChanges.map((x,i)=><p key={i}>{x.existingId?t('Existing tier','বিদ্যমান দামের ধাপ'):t('New tier','নতুন দামের ধাপ')} · {x.proposed.minQty} – {x.proposed.maxQty??'…'} · {x.prior?`৳${x.prior.pricePerUnit} → `:''}৳{x.proposed.pricePerUnit}</p>)}{review.wire.removedTierIds.length>0&&<p>{t('Removed tiers','অপসারিত দামের ধাপ')}: {review.wire.removedTierIds.join(', ')}</p>}{review.wire.removedVariantIds.length>0&&<p>{t('Removed options','অপসারিত অপশন')}: {review.wire.removedVariantIds.join(', ')}</p>}<details><summary>{t('All submitted terms','জমার সব শর্ত')}</summary><pre className="whitespace-pre-wrap break-all text-xs">{JSON.stringify(review.body,null,2)}</pre></details><div className="flex flex-wrap gap-2"><button data-submit-listing-edit type="button" className="min-h-11 rounded bg-primary p-2 text-white" disabled={loading} onClick={()=>void confirmEdit()}>{t('Confirm this edit','এই পরিবর্তন নিশ্চিত করুন')}</button><button type="button" data-cancel-listing-edit className="min-h-11 rounded border p-2" disabled={loading} onClick={()=>setReview(null)}>{t('Back to draft','খসড়ায় ফিরুন')}</button></div></section>}
        {!review&&<form onSubmit={handleSubmit} className="space-y-6">
          <ProductFormFields
            form={form}
            onFormChange={(patch) => {
              setForm((prev) => ({ ...prev, ...patch }));
              setError('');
            }}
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
            showIsActive
            serverIssues={serverIssues}
            onVideoRowDelete={handleVideoRowDelete}
          />

          <button
            data-preview-listing-edit type="submit"
            disabled={loading}
            className="w-full min-h-11 bg-primary text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 hover:bg-primary/90 transition-colors disabled:opacity-60"
          >
            {loading ? 'Saving…' : (
              <>
                <Save className="w-5 h-5" />
                {t('Review changes','পরিবর্তন পর্যালোচনা')}
              </>
            )}
          </button>
        </form>}

        {/* Task 92: the certification trust surface — the product's OWN
            supplier files real, verifiable certificates here; the PDP
            "Certifications" tab serves exactly these rows to buyers. */}
        {productId && !notFound && (
          <section className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 overflow-hidden shadow-sm">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-neutral-800 bg-slate-50 dark:bg-background/60">
              <h2 className="text-sm font-black text-slate-900 dark:text-neutral-100">Certifications &amp; compliance</h2>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-0.5">
                Shown to every buyer on the product page. File real, verifiable
                certificates only — false claims are strictly penalized.
              </p>
            </div>
            <ProductCertifications productId={productId} manage />
          </section>
        )}
      </div>
    </motion.div>
  );
}

export default SellerEditProductPage;
import { PageLoader } from '@/components/ui/page-loader'
