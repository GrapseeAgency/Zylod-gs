'use client'

/**
 * Quote Request (RFQ) page — id: 'quote-request'.
 *
 * Wired to the REAL RFQ system:
 *   - POST /api/rfq  (src/app/api/rfq/route.ts)
 *     Body: { title*, description*, categorySlug?, productId?, quantity?, unit?,
 *             targetPrice?, deliveryCity?, deadline?, items?: [
 *               { productName*, specifications?, quantity*, unit?, targetPrice? } ] }
 *     201 → { success: true, data: rfq } (rfq.id is the real request id)
 *     401 → { error: 'Authentication required' }
 *     400 → { error: 'title and description are required' | productId problems }
 *   - product context: GET /api/products/[id]
 *   - product picker:  GET /api/products?search=&limit=  (public list/search)
 *
 * An attached product and exact variant identify the requested SKU. A freeform
 * request can receive a seller's explicit one-SKU offer or stay inquiry-only.
 */

import { useWebLocale } from '@/lib/web-locale'
import {exactRfqPurchaseQuantity} from '@/lib/rfq-purchase-quantity'
import { CatalogBasketRequest,SourcingBasketRequest } from '@/components/rfq/whole-basket'
import React, { useState, useMemo, useCallback, useEffect } from 'react'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useNavigationStore } from '@/store/navigation-store'
import {useRfqFiling,RfqFilingPanel,RfqFilingNote} from '@/components/rfq/recoverable-filing'
import {parseServiceListing,reviewedServiceItem,serviceUnitText,type ServiceListing} from '@/components/product/use-reviewed-service-item'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import { PRODUCT_UNITS, PRODUCT_UNIT_LABELS, type ProductUnit } from '@/lib/product-contract'
import {
  ArrowLeft, FileText, Loader2, Package, Plus, Search,
  AlertTriangle, LogIn, RotateCcw, X,
} from 'lucide-react'

/* ─── Real API shapes ─── */

interface PickerProduct {
  reviewedListing:ServiceListing|null
  id: string
  name: string
  unit: string
  moq: number|null
  bundleSize: number | null
  variants: { id:string;variantName:string;variantValue:string;sku:string|null;stockQuantity:number }[]
  basePrice: number|null
  currency:string|null
  supplierName: string
  imageUrl: string | null
  categorySlug: string | null
  priceTiers: { minQty: number; maxQty: number | null; pricePerUnit: number }[]
}

function quoteContext(p:PickerProduct,bn:boolean){
 const item=reviewedServiceItem(p.reviewedListing,''),locale=bn?'bn-BD':'en-BD'
 return {unit:item?serviceUnitText(item,bn):null,minimum:p.moq===null?null:p.moq.toLocaleString(locale,{maximumFractionDigits:20}),
  price:p.basePrice!==null&&p.currency?new Intl.NumberFormat(locale,{style:'currency',currency:p.currency,currencyDisplay:'narrowSymbol',minimumFractionDigits:0,maximumFractionDigits:20}).format(p.basePrice):null}
}
interface CategoryOption {
  id: string
  name: string
  slug: string
}

/** Unit values the rfqRequests.unit comment allows: pcs | dozen | kg | carton | box | set */
// Older approved catalog listings actually use meter/liter/bag. Keep these
// inquiry units and the exact linked listing unit without changing catalog creation.
const RFQ_UNITS:readonly string[]=[...PRODUCT_UNITS,'meter','liter','bag']

interface FormState {
  title: string
  description: string
  quantity: string
  unit: string
  targetPrice: string
  deliveryCity: string
  deadline: string
  categorySlug: string
}

const EMPTY_FORM: FormState = {
  title: '',
  description: '',
  quantity: '',
  unit: 'pcs',
  targetPrice: '',
  deliveryCity: '',
  deadline: '',
  categorySlug: '',
}

interface FieldErrors {
  title?: string
  description?: string
  quantity?: string
  targetPrice?: string
  deadline?: string
  itemQuantity?: string
}

export function QuoteRequestPage() {
  const {t,language}=useWebLocale()
  const { goBack, navigate, pageParams } = useNavigationStore()
  const filing=useRfqFiling('single')
  const [basketMode,setBasketMode]=useState<'basket'|'sourcing-basket'|null>(pageParams?.mode==='basket'?'basket':pageParams?.mode==='sourcing-basket'?'sourcing-basket':null)

  // product-detail-page navigates here with { productId: product?.id || '' }
  const productId = typeof pageParams?.productId === 'string' ? pageParams.productId : (typeof pageParams?.id === 'string' ? pageParams.id : '')

  /* ─── Product context (from param or picker) ─── */
  const [pickedProductId, setPickedProductId] = useState('')
  const activeProductId = productId || pickedProductId
  const [selectedVariantId,setSelectedVariantId] = useState(typeof pageParams?.variantId==='string'?pageParams.variantId:'')
  const [product, setProduct] = useState<PickerProduct | null>(null)
  const [productLoading, setProductLoading] = useState(false)
  const [productError, setProductError] = useState<string | null>(null)
  const [productStatus, setProductStatus] = useState<number | null>(null)
  const [productRetry, setProductRetry] = useState(0)
  // A linked route is a buyer's explicit product choice. Never silently turn
  // it into a general RFQ while the catalog request is pending or failed.
  const attachedProductBlocked = !!activeProductId && (productLoading || !!productError || product?.id !== activeProductId)
  const variantBlocked=!!product?.variants.length && !product.variants.some(v=>v.id===selectedVariantId)

  /* ─── Picker state (only when navigated without a productId) ─── */
  const [pickerQuery, setPickerQuery] = useState('')
  const [pickerResults, setPickerResults] = useState<PickerProduct[]>([])
  const [pickerLoading, setPickerLoading] = useState(false)
  const [pickerError, setPickerError] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  const [categories, setCategories] = useState<CategoryOption[]>([])
  const [form, setForm] = useState<FormState>({...EMPTY_FORM,quantity:typeof pageParams?.quantity==='string'?pageParams.quantity:''})
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const submitting=filing.busy
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitStatus, setSubmitStatus] = useState<number | null>(null)

  const normalizePickerProduct = useCallback((raw: Record<string, unknown>): PickerProduct => {
    const supplier = raw.supplier as { companyName?: string } | undefined
    const category = raw.category as { slug?: string } | undefined
    const images = raw.images as { imageUrl?: string }[] | undefined
    const tiers = raw.priceTiers as { minQty: number; maxQty: number | null; pricePerUnit: number }[] | undefined
    return {
      reviewedListing: typeof raw.id==='string'?parseServiceListing(raw,raw.id):null,
      id: (raw.id as string) ?? '',
      name: (raw.name as string) ?? '',
      unit: typeof raw.unit==='string'?raw.unit:'',
      moq: typeof raw.moq==='number'&&Number.isFinite(raw.moq)&&raw.moq>0?raw.moq:null,
      bundleSize: typeof raw.bundleSize==='number' && raw.bundleSize>1 ? raw.bundleSize:null,
      variants:Array.isArray(raw.variants)?raw.variants.filter(v=>v && typeof v.id==='string'):[],
      basePrice: typeof raw.basePrice==='number'&&Number.isFinite(raw.basePrice)&&raw.basePrice>=0?raw.basePrice:null,
      currency:typeof raw.currency==='string'&&/^[A-Z]{3}$/.test(raw.currency)?raw.currency:null,
      supplierName: supplier?.companyName ?? '',
      imageUrl: (raw.thumbnailUrl as string | null) ?? (images?.[0]?.imageUrl as string | undefined) ?? null,
      categorySlug: category?.slug ?? null,
      priceTiers: Array.isArray(tiers)
        ? tiers
            .map((t) => ({ minQty: t.minQty, maxQty: t.maxQty ?? null, pricePerUnit: t.pricePerUnit }))
            .sort((a, b) => a.minQty - b.minQty)
        : [],
    }
  }, [])

  // Load the product when the page was opened from a product (PDP → Request Quote).
  const loadProduct = useCallback(async (id: string, signal:AbortSignal) => {
    setProductLoading(true)
    setProductError(null)
    setProductStatus(null)
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(id)}`,{signal})
      if(signal.aborted)return
      if (res.ok) {
        const data = await res.json()
        const p = normalizePickerProduct(data?.data ?? {})
        if (p.id===id && p.unit.trim() && Array.isArray(data?.data?.variants)) {
          if(signal.aborted)return
          setProduct(p)
          setSelectedVariantId(prev=>p.variants.some(v=>v.id===prev)?prev:'')
          // Prefill from REAL product data — the buyer can edit everything.
          setForm((prev) => ({
            ...prev,
            title: prev.title || `Bulk quote: ${p.name}`,
            quantity: prev.quantity || (p.moq===null?'':String(p.moq)),
            unit: p.bundleSize ? 'bundle' : p.unit,
            categorySlug: prev.categorySlug || p.categorySlug || '',
          }))
        } else {
          setProductError('Product data was incomplete in the catalog response.')
        }
      } else {
        setProductError(
          res.status === 404
            ? 'This product could not be found — it may have been removed or is awaiting review.'
            : `Could not load the product (HTTP ${res.status}). Try again.`
        )
        setProductStatus(res.status)
      }
    } catch {
      if(!signal.aborted)setProductError('Could not reach the product service. Check your connection and try again.')
    } finally {
      if(!signal.aborted)setProductLoading(false)
    }
  }, [normalizePickerProduct])

  useEffect(() => {
    if(!activeProductId)return
    const controller=new AbortController()
    void loadProduct(activeProductId,controller.signal)
    return ()=>controller.abort()
  }, [activeProductId, productRetry, loadProduct])

  useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const res = await fetch('/api/categories')
        if (res.ok && mounted) {
          const data = await res.json()
          const cats = Array.isArray(data?.data) ? data.data : []
          setCategories(
            cats.map((c: Record<string, unknown>) => ({
              id: (c.id as string) ?? '',
              name: (c.name as string) ?? '',
              slug: (c.slug as string) ?? '',
            }))
          )
        }
      } catch {
        // Category select is optional — the form still works without it.
      }
    })()
    return () => { mounted = false }
  }, [])

  /* ─── Picker search ─── */
  const runPickerSearch = useCallback(async () => {
    setPickerLoading(true)
    setPickerError(null)
    try {
      const params = new URLSearchParams({ limit: '8', page: '1' })
      if (pickerQuery.trim()) params.set('search', pickerQuery.trim())
      const res = await fetch(`/api/products?${params.toString()}`)
      if (res.ok) {
        const data = await res.json()
        const items = Array.isArray(data?.data) ? data.data.map(normalizePickerProduct) : []
        setPickerResults(items)
      } else {
        setPickerError(`Product search failed (HTTP ${res.status}). Try again.`)
        setPickerResults([])
      }
    } catch {
      setPickerError('Could not reach the product service. Check your connection and try again.')
      setPickerResults([])
    } finally {
      setPickerLoading(false)
    }
  }, [pickerQuery, normalizePickerProduct])

  // Open the picker with the first page of real products already loaded.
  const openPicker = useCallback(() => {
    setPickerOpen(true)
    runPickerSearch()
  }, [runPickerSearch])

  const attachProduct = useCallback((p: PickerProduct) => {
    setProduct(null);setSelectedVariantId('');setPickedProductId(p.id);setPickerOpen(false);setProductError(null)
  }, [])
  const detachProduct = useCallback(() => {
    setPickedProductId('');setProduct(null);setSelectedVariantId('');setProductLoading(false);setProductError(null)
  }, [])

  /* ─── Validation mirroring the REAL API rules ───
   * POST /api/rfq enforces exactly: title + description present.
   * Everything else is optional; quantities are Int, targetPrice is Float,
   * deadline must parse as a date. Mirror those types strictly. */
  const validate = useCallback((): FieldErrors => {
    const errors: FieldErrors = {}
    if (!form.title.trim()) errors.title = 'Title is required.'
    if (!form.description.trim()) errors.description = 'Describe what you need — suppliers quote from this.'
    if(product && !form.quantity.trim())errors.quantity='Enter the quantity of the attached SKU.'
    if (form.quantity.trim()) {
      if(exactRfqPurchaseQuantity(form.quantity)===null) errors.quantity='Enter a positive exact quantity without rounding to hundredths.'
    }
    if (form.targetPrice.trim()) {
      if (exactPurchaseQuantity(form.targetPrice)===null) errors.targetPrice=t('Enter a positive target price with up to two decimal places.')
    }
    if (form.deadline) {
      const d = new Date(form.deadline)
      if (Number.isNaN(d.getTime())) errors.deadline = 'Deadline must be a valid date.'
    }
    return errors
  }, [form,product,t])

  const today = useMemo(() => new Date().toISOString().slice(0, 10), [])

  const setField = useCallback((patch: Partial<FormState>) => {
    setForm((prev) => ({ ...prev, ...patch }))
  }, [])

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setSubmitError(null)
    setSubmitStatus(null)
    if (attachedProductBlocked || variantBlocked) {
      setSubmitError(variantBlocked?'Choose a specific product variant before submitting.':'Wait for the attached product to load, or retry its catalog lookup before submitting.')
      return
    }

    const errors = validate()
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      toast.error('Check the highlighted fields')
      return
    }

    // Exact POST /api/rfq contract — nothing invented, nothing missing.
    const quantityText=form.quantity.trim()||null
    const targetPriceNum=form.targetPrice.trim()?exactPurchaseQuantity(form.targetPrice):null
    const unitValue = form.unit

    const body: Record<string, unknown> = {
      title: form.title.trim(),
      description: form.description.trim(),
    }
    if (form.categorySlug) body.categorySlug = form.categorySlug
    if (quantityText!==null) body.quantity=quantityText
    body.unit = unitValue
    if (targetPriceNum != null) body.targetPrice = targetPriceNum
    if (form.deliveryCity.trim()) body.deliveryCity = form.deliveryCity.trim()
    if (form.deadline) body.deadline = form.deadline
    const requested=product?reviewedServiceItem(product.reviewedListing,selectedVariantId):null
    if(product&&!requested){setSubmitError(t('The current SKU and purchasing unit could not be verified. Nothing has been filed.'));return}
    if (product && requested) {
      body.expectedItem=requested
      // Task 55-b: LINK the RFQ to the marketplace product — this is what makes
      // an accepted quote convertible into a real order later. The id is the
      // real catalog id (param or picker), never invented.
      body.productId = product.id
      if(selectedVariantId)body.variantId=selectedVariantId
      // Product context also stays a real line item (existing behaviour kept).
      body.items = [
        {
          productName: product.name,
          ...(selectedVariantId?{specifications: product.variants.filter(v=>v.id===selectedVariantId).map(v=>`${v.variantName}: ${v.variantValue}`).join('')}:{}),
          quantity: quantityText??String(product.moq),
          unit: unitValue,
          ...(targetPriceNum != null ? { targetPrice: targetPriceNum } : {}),
        },
      ]
    }

    if(!filing.signedIn){setSubmitStatus(401);setSubmitError(t('Sign in as a buyer to send a quote request.'));return}
    await filing.file(body,[form.title.trim(),form.description.trim(),...(requested?[requested.productName+' · '+[requested.productSku,requested.variantSku].filter(Boolean).join(' · '),String(quantityText??product?.moq)+' '+serviceUnitText(requested,language==='bn')]:quantityText?[quantityText+' '+unitValue]:[]),...(targetPriceNum===null?[]:['৳'+targetPriceNum]),...[form.categorySlug,form.deliveryCity,form.deadline].filter(Boolean)])
  }, [submitting, attachedProductBlocked, variantBlocked, validate, form, product, selectedVariantId, filing,language,t])

  if(basketMode)return basketMode==='basket'?<CatalogBasketRequest onBack={()=>setBasketMode(null)}/>:<SourcingBasketRequest onBack={()=>setBasketMode(null)}/>

  if(filing.receipt||filing.attempt||filing.invalid)return <RfqFilingPanel filing={filing} onFreshReview={()=>setProductRetry(v=>v+1)}/>

  return (
    <div className="min-h-screen bg-background pb-16 text-slate-900 dark:text-neutral-100">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:px-6">
        <div className="md:max-w-2xl md:mx-auto flex items-center gap-3">
          <button
            onClick={goBack}
            aria-label={t("Go back")}
            className="md:hidden h-11 w-11 flex items-center justify-center rounded-full hover:bg-slate-100 dark:bg-card dark:hover:bg-card"
          >
            <ArrowLeft className="h-5 w-5 text-primary" />
          </button>
          <div>
            <h1 className="text-base md:text-lg font-black tracking-tight text-slate-900 dark:text-neutral-100">{t("Request a Bulk Quote")}</h1>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("Tell suppliers what you need — they respond with tiered offers.")}</p>
          </div>
        </div>
      </header>

      <div className="px-4 py-4 space-y-4 max-w-lg mx-auto md:max-w-2xl md:px-6 md:py-6">
        {!activeProductId&&<section className="rounded-xl border bg-card p-4 flex flex-wrap gap-3 items-center justify-between"><div><p className="font-semibold text-sm">{t('Need multiple catalog SKUs?')}</p><p className="text-xs text-muted-foreground">{t('Request one complete negotiated basket from one supplier.')}</p></div><Button variant="outline" onClick={()=>setBasketMode("basket")} className="min-h-11">{t('Request basket quote')}</Button><div className="w-full border-t pt-3 flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-sm">{t('Need competing supplier offers?')}</p><p className="text-xs text-muted-foreground">{t('Describe each requirement and compare matched listings.')}</p></div><Button variant="outline" onClick={()=>setBasketMode('sourcing-basket')} className="min-h-11">{t('Request sourcing basket')}</Button></div></section>}
        {/* ─── Product context ─── */}
        {activeProductId || product ? (
          (productLoading || (!product && !productError)) ? (
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-2xs p-4 flex gap-3">
              <Skeleton className="w-14 h-14 rounded-xl shrink-0" />
              <div className="flex-1 space-y-2 py-1">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
          ) : product ? (
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-2xs p-4 flex gap-3">
              <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-card shrink-0 overflow-hidden flex items-center justify-center">
                {product.imageUrl ? (
                  <img src={product.imageUrl} alt={product.name} className="w-full h-full object-cover" />
                ) : (
                  <Package className="h-6 w-6 text-slate-300" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-slate-800 dark:text-neutral-200 line-clamp-1">{product.name}</p>
                {product.supplierName ? (
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-0.5 line-clamp-1">{product.supplierName}</p>
                ) : null}
                <div className="text-xs space-y-1 mt-1 break-words" data-testid="rfq-reviewed-product-terms">
                  <p>{t('Listing SKU')}: <span className="font-mono break-all">{product.reviewedListing?.sku??t('Not recorded')}</span></p>
                  <p>{t('Catalog base price before options and tiers')}: {quoteContext(product,language==='bn').price??t('Not recorded')}{quoteContext(product,language==='bn').unit?' / '+quoteContext(product,language==='bn').unit:''}</p>
                  <p>{t('Bulk MOQ')}: {quoteContext(product,language==='bn').minimum??t('Not recorded')} {quoteContext(product,language==='bn').unit??''}</p>
                </div>
              </div>
              {!productId ? (
                <button
                  onClick={detachProduct}
                  aria-label={t("Remove attached product")}
                  className="h-11 w-11 flex items-center justify-center text-slate-400 dark:text-neutral-500 dark:text-neutral-400 hover:text-primary shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          ) : (
            <div className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-2xs p-4 text-center space-y-2">
              <AlertTriangle className="h-8 w-8 mx-auto text-primary" />
              <p className="text-xs font-bold text-slate-800 dark:text-neutral-200">{productError}</p>
              {productStatus ? <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">HTTP {productStatus} from /api/products</p> : null}
              <div className="flex items-center justify-center gap-2 pt-1">
                <Button variant="outline" size="sm" className="min-h-11 text-xs font-semibold text-primary border-primary" onClick={() => setProductRetry((t) => t + 1)}>
                  <RotateCcw className="h-3.5 w-3.5 mr-1.5" />{" "}{t("Retry")}
                </Button>
                {!productId && <Button variant="outline" size="sm" onClick={detachProduct}>{t("Remove attachment")}</Button>}
                <Button variant="outline" size="sm" className="min-h-11 text-xs font-semibold text-slate-600 dark:text-neutral-400 dark:text-neutral-500 border-slate-200 dark:border-neutral-800" onClick={() => navigate('category-browser')}>
                  {t("Browse Products")}
                </Button>
              </div>
            </div>
          )
        ) : (
          <div className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-2xs p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" />
              <p className="text-xs font-bold text-slate-800 dark:text-neutral-200">{t("Link a marketplace product (optional)")}</p>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
              Request an exact catalog SKU, or describe a single sourcing need. A seller can attach their own orderable SKU to a freeform quote; quotes without a SKU remain inquiries.
            </p>
            {!pickerOpen ? (
              <Button variant="outline" className="w-full min-h-11 text-xs font-bold rounded-xl border-slate-200 dark:border-neutral-800" onClick={openPicker}>
                <Search className="h-4 w-4 mr-1.5" /> Choose from catalog
              </Button>
            ) : (
              <div className="space-y-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    runPickerSearch()
                  }}
                  className="relative flex items-center"
                >
                  <Search className="absolute left-3 h-4 w-4 text-slate-400 dark:text-neutral-500 dark:text-neutral-400 pointer-events-none" />
                  <Input
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="Search products…"
                    aria-label={t("Search products to attach")}
                    className="pl-9 pr-4 h-11 bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 rounded-xl text-xs font-medium"
                  />
                </form>
                {pickerLoading ? (
                  <div className="space-y-2">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} className="flex gap-2 items-center border border-slate-100 dark:border-neutral-800 rounded-xl p-2">
                        <Skeleton className="w-10 h-10 rounded-lg" />
                        <Skeleton className="h-3 flex-1" />
                      </div>
                    ))}
                  </div>
                ) : pickerError ? (
                  <p className="text-[11px] font-bold text-primary">{pickerError}</p>
                ) : pickerResults.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 text-center py-3">
                    No approved products match this search.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-neutral-800 max-h-64 overflow-y-auto">
                    {pickerResults.map((p) => (
                      <li key={p.id} className="py-2 flex items-center gap-2">
                        <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-card shrink-0 overflow-hidden flex items-center justify-center">
                          {p.imageUrl ? (
                            <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                          ) : (
                            <Package className="h-5 w-5 text-slate-300" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-bold text-slate-800 dark:text-neutral-200 line-clamp-1">{p.name}</p>
                          <p className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                            {t('Catalog base price before options and tiers')}: {quoteContext(p,language==='bn').price??t('Not recorded')} / {quoteContext(p,language==='bn').unit??t('Not recorded')} · {t("MOQ")}: {quoteContext(p,language==='bn').minimum??t('Not recorded')} {quoteContext(p,language==='bn').unit??''}
                          </p>
                        </div>
                        <Button size="sm" variant="outline" className="min-h-11 px-3 text-[11px] font-bold rounded-lg border-slate-200 dark:border-neutral-800" onClick={() => attachProduct(p)}>
                          <Plus className="h-3.5 w-3.5 mr-0.5" /> Attach
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {/* ─── RFQ form — mirrors POST /api/rfq exactly ─── */}
        <form onSubmit={handleSubmit} className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-2xs p-4 md:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">{t("Request details")}</h2>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rfq-title" className="text-[11px] font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{t("Title *")}</Label>
            <Input
              id="rfq-title"
              value={form.title}
              onChange={(e) => setField({ title: e.target.value })}
              placeholder={product ? `Bulk quote: ${product.name}` : 'e.g. Weekly supply of packaging cartons'}
              className="h-11 bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 rounded-xl text-sm font-medium"
            />
            {fieldErrors.title ? <p className="text-[11px] font-bold text-primary">{fieldErrors.title}</p> : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rfq-description" className="text-[11px] font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{t("What do you need? *")}</Label>
            <textarea
              id="rfq-description"
              value={form.description}
              onChange={(e) => setField({ description: e.target.value })}
              rows={4}
              placeholder={
                product
                  ? 'Specs, grade, packaging, delivery city, payment terms…'
                  : 'Product type, specs, packaging, delivery city, payment terms…'
              }
              className="w-full min-h-11 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-background px-3 py-2.5 text-sm font-medium text-slate-800 dark:text-neutral-200 placeholder:text-slate-400 dark:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-primary"
            />
            {fieldErrors.description ? <p className="text-[11px] font-bold text-primary">{fieldErrors.description}</p> : null}
          </div>

          {!!product?.variants.length && <div className="space-y-1.5">
            <Label htmlFor="rfq-variant" className="text-xs font-bold">{t("Specific product variant *")}</Label>
            <select id="rfq-variant" value={selectedVariantId} onChange={e=>setSelectedVariantId(e.target.value)} className="w-full min-h-11 rounded-xl border bg-background px-3 text-sm">
              <option value="">{t("Choose the exact SKU variant")}</option>
              {product.variants.map(v=><option key={v.id} value={v.id}>{v.variantName}: {v.variantValue}{v.sku?` · ${v.sku}`:''} ({v.stockQuantity} available)</option>)}
            </select>
            <p className="text-xs text-muted-foreground">The supplier must quote this exact variant; a quote never reserves stock until an order is placed.</p>
          </div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rfq-quantity" className="text-[11px] font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                {t("Quantity")}{" "}{product?'· '+t('Bulk MOQ')+': '+(quoteContext(product,language==='bn').minimum??t('Not recorded'))+' '+(quoteContext(product,language==='bn').unit??''):''}
              </Label>
              <Input
                id="rfq-quantity"
                type="text"
                inputMode="decimal"
                aria-invalid={!!fieldErrors.quantity}
                value={form.quantity}
                onChange={(e) => setField({ quantity: e.target.value })}
                placeholder={form.unit === 'kg' ? 'e.g., 12.5 kg' : 'How many units'}
                className="h-11 bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 rounded-xl text-sm font-bold"
              />
              {fieldErrors.quantity ? <p className="text-[11px] font-bold text-primary">{t(fieldErrors.quantity)}</p> : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rfq-unit" className="text-[11px] font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{t("Unit")}</Label>
              <select
                id="rfq-unit"
                value={form.unit}
                disabled={!!activeProductId}
                onChange={(e) => setField({ unit: e.target.value })}
                className="w-full h-11 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-background px-3 text-sm font-medium text-slate-700 dark:text-neutral-300 focus:outline-none focus:ring-2 focus:ring-primary"
              >
                {RFQ_UNITS.map((u) => (
                  <option key={u} value={u}>{PRODUCT_UNIT_LABELS[u as ProductUnit]??u}</option>
                ))}
                {!RFQ_UNITS.includes(form.unit)&&<option value={form.unit}>{form.unit} (exact listing purchase unit)</option>}
              </select>
              {product?.bundleSize && <p className="text-xs text-muted-foreground">One purchased bundle contains {product.bundleSize} {product.unit}. Quantity and price are per bundle.</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rfq-target-price" className="text-[11px] font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                Target price (৳ per {form.unit}) — optional
              </Label>
              <Input
                id="rfq-target-price"
                inputMode="decimal"
                value={form.targetPrice}
                onChange={(e) => setField({ targetPrice: e.target.value })}
                placeholder={t("What you're aiming to pay")}
                className="h-11 bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 rounded-xl text-sm font-bold"
              />
              {fieldErrors.targetPrice ? <p className="text-[11px] font-bold text-primary">{fieldErrors.targetPrice}</p> : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rfq-deadline" className="text-[11px] font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{t("Deadline — optional")}</Label>
              <Input
                id="rfq-deadline"
                type="date"
                min={today}
                value={form.deadline}
                onChange={(e) => setField({ deadline: e.target.value })}
                className="h-11 bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 rounded-xl text-sm font-medium"
              />
              {fieldErrors.deadline ? <p className="text-[11px] font-bold text-primary">{fieldErrors.deadline}</p> : null}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rfq-city" className="text-[11px] font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{t("Delivery city — optional")}</Label>
              <Input
                id="rfq-city"
                value={form.deliveryCity}
                onChange={(e) => setField({ deliveryCity: e.target.value })}
                placeholder="e.g. Dhaka"
                className="h-11 bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 rounded-xl text-sm font-medium"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rfq-category" className="text-[11px] font-bold text-slate-600 dark:text-neutral-400 dark:text-neutral-500">{t("Category — optional")}</Label>
              <select
                id="rfq-category"
                value={form.categorySlug}
                onChange={(e) => setField({ categorySlug: e.target.value })}
                className="w-full h-11 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-background px-3 text-sm font-medium text-slate-700 dark:text-neutral-300 focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="">{t("No category")}</option>
                {categories.map((c) => (
                  <option key={c.id || c.slug} value={c.slug}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Verbatim API error / honest states */}
          {submitError && (
            <div className="rounded-xl border border-primary/30 bg-red-50 p-3 space-y-1.5">
              <div className="flex items-start gap-2">
                {submitStatus === 401 ? (
                  <LogIn className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                )}
                <p className="text-[11px] text-slate-700 dark:text-neutral-300">
                  {submitStatus === 401
                    ? `Sign in to submit a quote request — the server answered: “${submitError}”.`
                    : submitError}
                  {submitStatus ? <span className="text-slate-400 dark:text-neutral-500 dark:text-neutral-400"> (HTTP {submitStatus})</span> : null}
                </p>
              </div>
              {submitStatus === 401 && (
                <Button type="button" className="w-full min-h-11 text-xs font-bold rounded-xl" onClick={() => navigate('login')}>
                  {t("Sign In")}
                </Button>
              )}
            </div>
          )}

          <Button type="submit" disabled={!filing.ready || submitting || attachedProductBlocked || variantBlocked} className="w-full min-h-11 text-xs font-bold rounded-2xl shadow-md">
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> {t('Submitting request…')}
              </>
            ) : attachedProductBlocked ? (
              t(productError ? 'Retry the attached product first' : 'Loading attached product…')
            ) : variantBlocked ? (
              t('Choose a specific variant first')
            ) : (
              t('Submit Quote Request')
            )}
          </Button>
          <RfqFilingNote/>
        </form>
      </div>
    </div>
  )
}

export default QuoteRequestPage
