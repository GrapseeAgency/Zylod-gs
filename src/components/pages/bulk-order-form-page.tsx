'use client'

/** Build a mixed wholesale cart from approved catalog records; a cart action does not place an order. */
import React, { useState, useMemo, useCallback, useEffect,useRef } from 'react'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useNavigationStore } from '@/store/navigation-store'
import {formatSettlementBdt as formatPrice} from '@/lib/settlement-display'
import {reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {catalogCardTerms,type CatalogCardTerms} from '@/lib/search-listing-terms'
import {rfqSku} from '@/lib/rfq-offer'
import {sampleItem} from '@/lib/sample-request-terms'
import {readBulkWishlistReceipt,type BulkCartResult} from '@/lib/bulk-wishlist-receipt'
import {storedCatalogFiling,saveCatalogFiling,clearCatalogFiling,type CatalogBulkFiling} from '@/lib/catalog-bulk-filing'
import { useAuthStore } from '@/store/auth-store'
import { useCartStore, resolveClientUnitPrice, type ClientPriceTier } from '@/store/cart-store'
import {
  Search, ShoppingCart, Package, Plus, Trash2, Tag,
  Loader2, AlertTriangle, LogIn, RotateCcw, LayoutGrid, Layers,
  CheckCircle2, XCircle, Combine,
} from 'lucide-react'

/* ─── Server limit mirrored from the bulk contract (Zod .max(50)) ─── */
const BULK_MAX_ITEMS = 50

/* ─── Real API shapes ─── */

interface ApiVariant {
  sku:string|null
  id: string
  variantName: string
  variantValue: string
  stockQuantity: number
  priceOverride: number | null
}

interface CatalogProduct {
  sourceReason:string|null
  baseUnit:string;bundleSize:number|null;sku:string|null;currency:string;terms:CatalogCardTerms|null
  id: string
  name: string
  slug: string
  unit: string
  moq: number
  maxOrderQty: number | null
  basePrice: number
  stockQuantity: number
  thumbnailUrl: string | null
  supplierId: string
  supplierName: string
  imageUrl: string | null
  priceTiers: ClientPriceTier[]
  variants: ApiVariant[]
}

function normalizeProduct(raw: Record<string, unknown>): CatalogProduct {
  const supplier = raw.supplier as { id?: string; companyName?: string } | undefined
  const images = raw.images as { imageUrl?: string }[] | undefined
  const tiers = raw.priceTiers as ClientPriceTier[] | undefined
  const variants = raw.variants as ApiVariant[] | undefined
  return {
    sourceReason:typeof raw.reason==='string'?raw.reason:null,
    id: (raw.id as string) ?? '',
    name: (raw.name as string) ?? '',
    slug: (raw.slug as string) ?? '',
    unit:reviewedPurchaseUnitLabel(raw),baseUnit:typeof raw.unit==='string'?raw.unit:'',bundleSize:typeof raw.bundleSize==='number'?raw.bundleSize:null,sku:typeof raw.sku==='string'?raw.sku:null,currency:typeof raw.currency==='string'?raw.currency:'',terms:catalogCardTerms(raw),
    moq: (raw.moq as number) ?? 1,
    maxOrderQty: (raw.maxOrderQty as number | null) ?? null,
    basePrice: (raw.basePrice as number) ?? 0,
    stockQuantity: (raw.stockQuantity as number) ?? 0,
    thumbnailUrl: (raw.thumbnailUrl as string | null) ?? null,
    supplierId: (raw.supplierId as string) ?? supplier?.id ?? '',
    supplierName: supplier?.companyName ?? '',
    imageUrl: (raw.thumbnailUrl as string | null) ?? (images?.[0]?.imageUrl as string | undefined) ?? null,
    priceTiers: Array.isArray(tiers)
      ? tiers
          .map((t) => ({ minQty: t.minQty, maxQty: t.maxQty ?? null, pricePerUnit: t.pricePerUnit }))
          .sort((a, b) => a.minQty - b.minQty)
      : [],
    variants: Array.isArray(variants) ? variants : [],
  }
}

interface CategoryOption {
  id: string
  name: string
  slug: string
}

interface BuildRow {
  key: string
  product: CatalogProduct
  /** Raw decimal-safe text of the quantity input (kg lines accept "2.5").
   * The numeric value is parsed on demand — never parseInt-stripped. */
  qtyText: string
  stale?:boolean
  variantId: string | null
}

/* ─── Real per-item outcome shapes from POST /api/cart/bulk (top-level
 * `results` in the response — see src/app/api/cart/bulk/route.ts) ─── */

interface OutcomeView {
  quoteAtAdd?:BulkCartResult['quoteAtAdd']
  key: string
  productId: string
  name: string
  unit: string
  variantLabel: string | null
  status: 'added' | 'merged' | 'rejected'
  quantity: number
  previousQuantity?: number
  reason?: string
}

function reviewedItem(row:BuildRow){
  const p=row.product,v=row.variantId?p.variants.find(o=>o.id===row.variantId):null
  if(!p.terms?.available||p.currency!=='BDT'||(p.variants.length&&!v))return null
  const sku=rfqSku({...p,unit:p.baseUnit},v);return sku?sampleItem(sku,p.variants.length>0):null
}

export function BulkOrderFormPage({relatedProductId}:{relatedProductId?:string}={}) {
  const filingScope=useMemo(()=>relatedProductId?{relatedProductId}:undefined,[relatedProductId])
  const { navigate } = useNavigationStore()
  const { syncWithApi } = useCartStore()
  const { user } = useAuthStore()

  /* ─── Catalog discovery state ─── */
  const [searchInput, setSearchInput] = useState('')
  const [activeSearch, setActiveSearch] = useState('')
  const [categorySlug, setCategorySlug] = useState('')
  const [categories, setCategories] = useState<CategoryOption[]>([])
  const [catalog, setCatalog] = useState<CatalogProduct[]>([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [catalogStatus, setCatalogStatus] = useState<number | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  /* ─── Builder state ─── */
  const [rows, setRows] = useState<BuildRow[]>([])
  const [submitting,setSubmitting]=useState(false),working=useRef(false)
  const [filing,setFiling]=useState<CatalogBulkFiling|null>(null),[missing,setMissing]=useState(false),[locked,setLocked]=useState(false),[replayed,setReplayed]=useState(false)
  useEffect(()=>{
    setRows([]);setFiling(null);setMissing(false);setLocked(false);setOutcomes(null);setReplayed(false);setSubmitError(null);setAuthGate(null)
    if(user?.id){try{setFiling(storedCatalogFiling(user.id,filingScope))}catch{setLocked(true)}}
  },[user?.id,filingScope])
  const [authGate, setAuthGate] = useState<{ message: string } | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [outcomes, setOutcomes] = useState<OutcomeView[] | null>(null)

  const fetchCategories = useCallback(async () => {
    try {
      const res = await fetch('/api/categories')
      if (res.ok) {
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
      // Category filter is optional — the search itself still works.
    }
  }, [])

  const fetchCatalog = useCallback(async () => {
    setCatalogLoading(true)
    setCatalogError(null)
    setCatalogStatus(null)
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' })
      if (activeSearch.trim()) params.set('search', activeSearch.trim())
      if (categorySlug) params.set('category', categorySlug)
      const url=relatedProductId?`/api/products/${encodeURIComponent(relatedProductId)}/frequently-bought?view=worksheet&limit=4`:`/api/products?${params.toString()}`
      const res = await fetch(url,{cache:'no-store'})
      if (res.ok) {
        const data = await res.json()
        const items = relatedProductId
          ? data?.data?.anchor?.id===relatedProductId&&Array.isArray(data.data.related)?[data.data.anchor,...data.data.related].map(normalizeProduct):[]
          : Array.isArray(data?.data) ? data.data.map(normalizeProduct) : []
        setCatalog((prev) => (page > 1 ? [...prev, ...items] : items))
        setTotalPages(
          data?.pagination?.totalPages && Number(data.pagination.totalPages) > 0
            ? Number(data.pagination.totalPages)
            : 1
        )
      } else {
        setCatalogError(relatedProductId && res.status===404 ? "The source listing is no longer available. An earlier cart receipt can still be checked." : `Product catalog failed (HTTP ${res.status}). Try again.`)
        setCatalogStatus(res.status)
        setCatalog([])
      }
    } catch {
      setCatalogError('Could not reach the product catalog. Check your connection and try again.')
      setCatalog([])
    } finally {
      setCatalogLoading(false)
    }
  }, [activeSearch, categorySlug, page, relatedProductId])

  useEffect(() => {
    if(!relatedProductId)void fetchCategories()
  }, [fetchCategories,relatedProductId])

  useEffect(() => {
    fetchCatalog()
  }, [fetchCatalog, retryToken])

  /* ─── Row management ─── */

  const addRow = useCallback((product: CatalogProduct) => {
    const key = `${product.id}::base`
    setRows((prev) => {
      if (prev.some((r) => r.key === key)) {
        toast.info('Already in your bulk list', { description: product.name })
        return prev
      }
      if (prev.length >= BULK_MAX_ITEMS) {
        toast.error(`Bulk list is limited to ${BULK_MAX_ITEMS} lines per request`)
        return prev
      }
      return [
        ...prev,
        {
          key,
          product,
          qtyText: String(product.moq),
          variantId: null,
        },
      ]
    })
    toast.success('Added to bulk list', { description: `${product.name} · MOQ ${product.moq} ${product.unit}` })
  }, [])

  const removeRow = useCallback((key: string) => {
    setRows((prev) => prev.filter((r) => r.key !== key))
  }, [])

  const setRowQtyText=useCallback((key:string,value:string)=>setRows(prev=>prev.map(r=>r.key===key?{...r,qtyText:value}:r)),[])
  const refreshRow=async(row:BuildRow)=>{
    try{
      const res=await fetch('/api/products/'+encodeURIComponent(row.product.id),{credentials:'include',cache:'no-store'}),j=await res.json()
      if(!res.ok||!j?.data||j.data.id!==row.product.id)throw Error()
      const product=normalizeProduct(j.data);setRows(prev=>prev.map(r=>r.key===row.key?{...r,product,variantId:product.variants.some(v=>v.id===r.variantId)?r.variantId:null,stale:false}:r))
    }catch{setSubmitError('Current catalog terms could not be loaded. Do not submit this stale line.')}
  }
  const setRowVariant = useCallback((key: string, variantId: string | null) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, variantId } : r)))
  }, [])

  /** Numeric quantity of a row, parsed from its decimal-safe text. */
  const rowQuantity = useCallback((row: BuildRow): number => {
    return exactPurchaseQuantity(row.qtyText)??NaN
  }, [])

  /* ─── Canonical pricing per row ─── */

  const rowPrice = useCallback(
    (row: BuildRow) => {
      const quantity = rowQuantity(row)
      const variant = row.variantId ? row.product.variants.find((v) => v.id === row.variantId) : null
      const unitPrice = resolveClientUnitPrice({
        basePrice: row.product.basePrice,
        variantPriceOverride: variant?.priceOverride ?? null,
        priceTiers: row.product.priceTiers,
        quantity: Number.isFinite(quantity) ? quantity : 0,
      })
      return { unitPrice, totalPrice: Math.round(unitPrice * quantity * 100)/100 }
    },
    [rowQuantity]
  )

  const rowLimit = useCallback((row: BuildRow) => {
    if (row.variantId) {
      const variant = row.product.variants.find((v) => v.id === row.variantId)
      if (variant) return Math.min(variant.stockQuantity,row.product.stockQuantity)
    }
    return row.product.stockQuantity
  }, [])

  const rowError = useCallback(
    (row: BuildRow): string | null => {
      const { product } = row
      const quantity = rowQuantity(row)
      if(row.stale)return 'The reviewed SKU, pack or price changed. Load current terms before resubmitting.'
      if(!product.terms?.available)return 'The current minimum is unavailable for this purchasing unit.'
      if(product.variants.length&&!row.variantId)return 'Choose an exact buying option.'
      if(!reviewedItem(row))return 'The current purchasing basis is unavailable.'
      if(!Number.isFinite(quantity))return 'Enter a positive quantity with up to two decimal places. Your input has not been changed.'
      if(quantity>10000)return 'Maximum 10,000 purchasing units per cart line.'
      if(exactPurchaseQuantity(rowPrice(row).unitPrice)===null)return 'Current BDT unit price unavailable.'
      if (product.maxOrderQty != null && product.moq > product.maxOrderQty) {
        return `Unorderable: MOQ (${product.moq}) is above the max order quantity (${product.maxOrderQty}).`
      }
      if (quantity < product.moq) {
        return `Below MOQ — minimum ${product.moq} ${product.unit}.`
      }
      if (product.maxOrderQty != null && quantity > product.maxOrderQty) {
        return `Above the max order quantity (${product.maxOrderQty} ${product.unit}).`
      }
      const stock = rowLimit(row)
      if (quantity > stock) {
        return `Only ${stock.toLocaleString()} ${product.unit} in stock${row.variantId ? ' for this variant' : ''}.`
      }
      return null
    },
    [rowQuantity, rowLimit,rowPrice]
  )

  const { grandTotal, totalUnits, allValid } = useMemo(() => {
    let grandTotal = 0
    const groups=new Map<string,number>();let allValid=rows.length>0
    for(const row of rows){
      if(rowError(row)){allValid=false;continue}
      const q=rowQuantity(row);groups.set(row.product.unit,(groups.get(row.product.unit)??0)+Math.round(q*100))
      grandTotal+=Math.round(rowPrice(row).totalPrice*100)
    }
    return {grandTotal:grandTotal/100,totalUnits:[...groups].map(([unit,small])=>(small/100).toLocaleString('en-BD',{maximumFractionDigits:2})+' '+unit).join(' + '),allValid}
  },[rows,rowPrice,rowError,rowQuantity])

  const send=async(f:CatalogBulkFiling,mode:'create'|'lookup'|'retry')=>{
    if(working.current||useAuthStore.getState().user?.id!==f.buyerId)return
    working.current=true;setSubmitting(true);setSubmitError(null);setOutcomes(null);setReplayed(false)
    try{
      const res=await fetch('/api/cart/bulk',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':f.key},
        body:JSON.stringify(mode==='lookup'?{items:f.items,recoverOnly:true}:{items:f.items})}),body=await res.json().catch(()=>null)
      if(useAuthStore.getState().user?.id!==f.buyerId)return
      if(!res.ok){
        if(mode==='lookup'&&res.status===409&&body?.code==='bulk_cart_filing_not_found'){setMissing(true);setSubmitError('No receipt is recorded yet. This check did not add anything. You can explicitly retry the original lines with the same key.');return}
        if(mode==='create'&&res.status===400){clearCatalogFiling(f,filingScope);setFiling(null);setSubmitError(body?.error||'This cart request was not accepted.');return}
        if(res.status===401)setAuthGate({message:'Sign in to your original buyer account to recover this receipt.'})
        throw Error()
      }
      const checked=readBulkWishlistReceipt(body,f.items,true);if(!checked)throw Error()
      const views=checked.results.map((r,i):OutcomeView=>{
        const l=f.items[i],sku=l.expectedItem
        return {key:l.productId+'::'+(l.variantId??''),productId:l.productId,name:sku.productName,unit:reviewedPurchaseUnitLabel({unit:sku.baseUnit,bundleSize:sku.bundleSize}),
        variantLabel:sku.variantId?[sku.variantName,sku.variantValue,sku.variantSku].filter(Boolean).join(' · '):null,status:r.status,quantity:r.quantity,previousQuantity:r.previousQuantity,reason:r.reason,quoteAtAdd:r.quoteAtAdd}
      })
      setOutcomes(views);setReplayed(body.replayed===true)
      const byProduct=new Map(checked.results.map(r=>[r.productId,r]))
      setRows(prev=>prev.flatMap(r=>{const result=byProduct.get(r.product.id);if(!result||result.variantId!==r.variantId)return [r];return result.status==='rejected'?[{...r,stale:!!result.reviewChanged}]:[]}))
      clearCatalogFiling(f,filingScope);setFiling(null);setMissing(false)
      const accepted=views.filter(v=>v.status!=='rejected');if(accepted.length)await syncWithApi(f.buyerId)
      if(views.every(v=>v.status!=='rejected')&&mode==='create'&&body.replayed!==true){toast.success('Selected lines added to cart');navigate('cart')}
    }catch{setSubmitError('The original cart action was not confirmed. Check its receipt before adding more goods.')}
    finally{working.current=false;setSubmitting(false)}
  }
  const handleSubmit=()=>{
    if(working.current||filing||locked||!allValid||!rows.length)return
    if(!user?.id||user.userType!=='buyer'){setAuthGate({message:'Sign in as a buyer to add these lines to your cart.'});return}
    try{
      const prior=storedCatalogFiling(user.id,filingScope);if(prior){setFiling(prior);return}
      const f:CatalogBulkFiling={buyerId:user.id,key:crypto.randomUUID(),items:rows.map(row=>({productId:row.product.id,variantId:row.variantId,quantity:rowQuantity(row),expectedItem:reviewedItem(row)!,expectedCurrency:'BDT',expectedUnitPrice:rowPrice(row).unitPrice}))}
      saveCatalogFiling(f,filingScope);setMissing(false);setFiling(f);void send(f,'create')
    }catch{setLocked(true);setSubmitError('This tab cannot safely retain the original receipt key. No new request was sent.')}
  }

  return (
    <div className="min-h-screen bg-background pb-28 md:pb-10 text-slate-900 dark:text-neutral-100">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:px-6">
        <div className="md:max-w-6xl md:mx-auto">
          <h1 className="text-base md:text-xl font-black tracking-tight text-slate-900 dark:text-neutral-100 flex items-center gap-2">
            <LayoutGrid className="h-5 w-5 text-primary" />
            {relatedProductId?'Related wholesale products':'Bulk Order Builder'}
          </h1>
          <p className="text-[11px] md:text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-0.5">
            {relatedProductId ? 'Choose individual listings from the same supplier or category. Review each exact pack, option and quantity. No bundle discount, freight or order is implied.' : 'Build a cart using exact quantities, options and prices in BDT. Nothing is ordered, paid or reserved here.'}
          </p>
        </div>
      </header>

      <main className="px-4 py-4 space-y-5 max-w-lg mx-auto md:max-w-6xl md:px-6 md:py-6 lg:grid lg:grid-cols-3 lg:gap-6 lg:space-y-0 lg:items-start">
        {/* ─── Product finder ─── */}
        <section className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-2xs p-4 lg:col-span-2 order-2 lg:order-1">
          {!relatedProductId && <form
            onSubmit={(e) => {
              e.preventDefault()
              setPage(1)
              setActiveSearch(searchInput.trim())
            }}
            className="relative flex items-center"
          >
            <Search className="absolute left-3.5 h-4 w-4 text-slate-400 dark:text-neutral-500 dark:text-neutral-400 pointer-events-none" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search the wholesale catalog…"
              aria-label="Search catalog products"
              className="pl-10 pr-4 h-11 bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 rounded-xl text-sm font-medium focus-visible:ring-primary"
            />
          </form>}

          {/* Category filter — real slugs from GET /api/categories */}
          {categories.length > 0 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar mt-3 pb-1">
              <button
                onClick={() => { setPage(1); setCategorySlug('') }}
                className={`shrink-0 min-h-11 px-3 rounded-full text-xs font-bold border transition-colors ${
                  categorySlug === ''
                    ? 'bg-primary text-white border-primary'
                    : 'bg-white dark:bg-gray-900 text-slate-600 dark:text-neutral-400 border-slate-200 dark:border-neutral-800 hover:border-primary'
                }`}
              >
                All categories
              </button>
              {categories.slice(0, 10).map((c) => (
                <button
                  key={c.id || c.slug}
                  onClick={() => { setPage(1); setCategorySlug(c.slug) }}
                  className={`shrink-0 min-h-11 px-3 rounded-full text-xs font-bold border transition-colors ${
                    categorySlug === c.slug
                      ? 'bg-primary text-white border-primary'
                      : 'bg-white dark:bg-gray-900 text-slate-600 dark:text-neutral-400 border-slate-200 dark:border-neutral-800 hover:border-primary'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          {relatedProductId && !catalogLoading && !catalogError && catalog.length===1 && <p role="status" className="text-sm text-muted-foreground">No other current listings were found from this supplier or category.</p>}
          {/* Catalog results */}
          <div className="mt-4">
            {catalogLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="border border-slate-100 dark:border-neutral-800 rounded-2xl p-3 flex gap-3">
                    <Skeleton className="w-14 h-14 rounded-xl shrink-0" />
                    <div className="flex-1 space-y-2 py-1">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                    <Skeleton className="h-11 w-20 rounded-xl" />
                  </div>
                ))}
              </div>
            ) : catalogError ? (
              <div className="text-center py-10 border border-slate-100 dark:border-neutral-800 rounded-2xl">
                <AlertTriangle className="h-10 w-10 mx-auto text-primary mb-2" />
                <p className="text-sm font-bold text-slate-800 dark:text-neutral-200">{catalogError}</p>
                {catalogStatus ? <p className="text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">HTTP {catalogStatus} from /api/products</p> : null}
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 min-h-11 text-xs font-semibold text-primary border-primary"
                  onClick={() => setRetryToken((t) => t + 1)}
                >
                  <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Retry
                </Button>
              </div>
            ) : catalog.length === 0 ? (
              <div className="text-center py-10 border border-slate-100 dark:border-neutral-800 rounded-2xl">
                <Package className="h-10 w-10 mx-auto text-slate-300 mb-2" />
                <p className="text-sm font-bold text-slate-800 dark:text-neutral-200">No products found</p>
                <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs mx-auto">
                  {activeSearch || categorySlug
                    ? 'Nothing matches this search or category yet. Try different terms.'
                    : 'The wholesale catalog is empty right now. Check back soon.'}
                </p>
              </div>
            ) : (
              <>
                <ul className="divide-y divide-slate-100 dark:divide-neutral-800 max-h-[420px] overflow-y-auto">
                  {catalog.map((p) => {
                    const savings = p.terms?.savings
                    const outOfStock=!p.terms?.available
                    return (
                      <li key={p.id} className="py-3 flex items-center gap-3">
                        <div className="w-14 h-14 rounded-xl bg-slate-100 dark:bg-card shrink-0 overflow-hidden flex items-center justify-center">
                          {p.imageUrl ? (
                            <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                          ) : (
                            <Package className="h-6 w-6 text-slate-300" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-slate-800 dark:text-neutral-200 line-clamp-1">{p.name}</p>
                          {relatedProductId&&p.sourceReason&&<p className="text-xs text-muted-foreground">{p.sourceReason}</p>}
                          <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-0.5">
                            {p.terms?.available&&p.terms.min!==null?formatPrice(p.terms.min)+(p.terms.max!==null&&p.terms.max!==p.terms.min?'–'+formatPrice(p.terms.max):'')+'/'+p.unit:'Minimum unavailable'} · MOQ {p.moq.toLocaleString()} {p.unit}
                            {p.variants.length > 0 ? ` · ${p.variants.length} variant${p.variants.length === 1 ? '' : 's'}` : ''}
                          </p>
                          {savings ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 rounded-md px-1.5 py-0.5 mt-1">
                              <Tag className="h-2.5 w-2.5" />
                              Save {savings.percent}% at {savings.from.toLocaleString()}–{savings.through.toLocaleString()} {p.unit}
                            </span>
                          ) : null}
                        </div>
                        <Button
                          size="sm"
                          onClick={() => addRow(p)}
                          disabled={outOfStock||submitting||!!filing||locked}
                          className="min-h-11 px-3 text-xs font-bold rounded-xl shrink-0"
                          title={outOfStock ? 'Minimum unavailable' : `Add ${p.name} to the bulk list`}
                        >
                          <Plus className="h-4 w-4 mr-1" /> Add
                        </Button>
                      </li>
                    )
                  })}
                </ul>
                {page < totalPages && (
                  <div className="pt-3 text-center">
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-11 text-xs font-semibold text-primary border-primary"
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Load more products (page {page + 1} of {totalPages})
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* ─── Order summary ─── */}
        <section className="bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 shadow-2xs p-4 space-y-3 order-1 lg:order-2 lg:sticky lg:top-20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <h2 className="text-xs font-bold text-slate-900 dark:text-neutral-100">Your Bulk Order</h2>
            </div>
            <span className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
              {rows.length} line{rows.length === 1 ? '' : 's'}
            </span>
          </div>

          {locked&&<p role="alert">This tab cannot recover its pending catalog request. Check your current cart before making another addition.</p>}
          {filing&&<div className="space-y-2 rounded-xl border p-3"><h2 className="font-semibold">Original catalog cart request</h2>
            <p className="text-sm">Checking its receipt does not add merchandise. Your original quantities, options and prices stay together.</p>
            <ul>{filing.items.map(l=><li className="break-words text-sm" key={l.productId+':'+(l.variantId??'')}>{l.expectedItem.productName} · {[l.expectedItem.variantName,l.expectedItem.variantValue].filter(Boolean).join(': ')} {l.quantity} {reviewedPurchaseUnitLabel({unit:l.expectedItem.baseUnit,bundleSize:l.expectedItem.bundleSize})} at {formatPrice(l.expectedUnitPrice)}</li>)}</ul>
            <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={submitting} onClick={()=>void send(filing,'lookup')}>Check original catalog receipt</Button>
            {missing&&<Button disabled={submitting} onClick={()=>void send(filing,'retry')}>Retry original catalog request with same key</Button>}</div></div>}
          {replayed&&<p role="status">Original catalog receipt recovered. Nothing was added again. Open the cart for its current balance.</p>}
          {/* Auth gate — the REAL 401 from POST /api/cart/bulk */}
          {authGate && (
            <div className="rounded-xl border border-primary/30 bg-red-50 p-4 text-center space-y-2">
              <LogIn className="h-6 w-6 mx-auto text-primary" />
              <p className="text-xs font-bold text-slate-800 dark:text-neutral-200">Sign in to add to your cart</p>
              <p className="text-[11px] text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                The bulk cart API answered: &ldquo;{authGate.message}&rdquo; — cart persistence requires a buyer account.
              </p>
              <Button
                className="w-full min-h-11 text-xs font-bold rounded-xl"
                onClick={() => navigate('login')}
              >
                Sign In
              </Button>
              <button
                className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400 dark:text-neutral-500 hover:text-primary min-h-11"
                onClick={() => setAuthGate(null)}
              >
                Keep editing without an account
              </button>
            </div>
          )}

          {submitError && (
            <div className="rounded-xl border border-primary/30 bg-red-50 p-3 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-primary mt-0.5 shrink-0" />
              <p className="text-[11px] text-slate-700 dark:text-neutral-300">{submitError}</p>
            </div>
          )}

          {/* Per-item server outcomes — the REAL results[] of the last bulk
              submit, rendered honestly per line. */}
          {outcomes && outcomes.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-background p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500 uppercase tracking-wide">
                  Server outcomes — last submit
                </p>
                <button
                  className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400 dark:text-neutral-500 hover:text-primary min-h-11 px-2"
                  onClick={() => setOutcomes(null)}
                >
                  Dismiss
                </button>
              </div>
              <ul className="space-y-1.5 max-h-48 overflow-y-auto scrollbar-thin">
                {outcomes.map((o) => (
                  <li key={o.key} className="flex items-start gap-2 text-[11px] leading-snug">
                    {o.status === 'added' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 mt-0.5 shrink-0" />
                    ) : o.status === 'merged' ? (
                      <Combine className="h-3.5 w-3.5 text-amber-600 mt-0.5 shrink-0" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 dark:text-neutral-200 line-clamp-1">{o.name}</p>
                      {o.quoteAtAdd&&<p className="text-xs">Recorded at this addition: {formatPrice(o.quoteAtAdd.unitPrice)} / {reviewedPurchaseUnitLabel(o.quoteAtAdd)} · {formatPrice(o.quoteAtAdd.lineTotal)} for the resulting line.</p>}
                      {o.status === 'added' && (
                        <p className="text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                          Added to cart — {o.quantity.toLocaleString()} {o.unit}
                          {o.variantLabel ? ` · ${o.variantLabel}` : ''}
                        </p>
                      )}
                      {o.status === 'merged' && (
                        <p className="text-slate-600 dark:text-neutral-400 dark:text-neutral-500">
                          Merged into your existing cart line —{' '}
                          {(o.previousQuantity ?? 0).toLocaleString()} → {o.quantity.toLocaleString()} {o.unit}
                          {o.variantLabel ? ` · ${o.variantLabel}` : ''}
                        </p>
                      )}
                      {o.status === 'rejected' && (
                        <p className="text-primary">
                          Rejected — {o.reason || 'no reason given'}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {outcomes.some((o) => o.status !== 'rejected') && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full min-h-11 text-xs font-semibold text-primary border-primary"
                  onClick={() => navigate('cart')}
                >
                  <ShoppingCart className="h-3.5 w-3.5 mr-1.5" /> View cart
                </Button>
              )}
            </div>
          )}

          {rows.length === 0 ? (
            <div className="text-center py-8 border border-dashed border-slate-200 dark:border-neutral-800 rounded-xl">
              <Package className="h-8 w-8 mx-auto text-slate-300 mb-2" />
              <p className="text-xs font-semibold text-slate-700 dark:text-neutral-300">No lines yet</p>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1 px-4">
                Search above and press &ldquo;Add&rdquo; to start building a multi-product wholesale order.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800 max-h-[320px] overflow-y-auto -mx-1 px-1">
              {rows.map((row) => {
                const { unitPrice, totalPrice } = rowPrice(row)
                const error = rowError(row)
                const savings = row.product.terms?.savings
                const variant = row.variantId ? row.product.variants.find((v) => v.id === row.variantId) : null
                return (
                  <li key={row.key} className="py-3 space-y-2">
                    <div className="flex items-start gap-2">
                      <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-card shrink-0 overflow-hidden flex items-center justify-center">
                        {row.product.imageUrl ? (
                          <img src={row.product.imageUrl} alt={row.product.name} className="w-full h-full object-cover" />
                        ) : (
                          <Package className="h-5 w-5 text-slate-300" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-slate-800 dark:text-neutral-200 line-clamp-1">{row.product.name}</p>
                        <p className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                          {row.product.supplierName ? `${row.product.supplierName} · ` : ''}
                          MOQ {row.product.moq.toLocaleString()} {row.product.unit}
                          {row.product.maxOrderQty != null ? ` · max ${row.product.maxOrderQty.toLocaleString()}` : ''}
                        </p>
                      </div>
                      <button
                        disabled={submitting||!!filing||locked} onClick={() => removeRow(row.key)}
                        aria-label={`Remove ${row.product.name} from bulk list`}
                        className="h-11 w-11 flex items-center justify-center text-slate-400 dark:text-neutral-500 dark:text-neutral-400 hover:text-primary shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Variant picker — real stock + real priceOverride */}
                    {row.product.variants.length > 0 && (
                      <select
                        disabled={submitting||!!filing||locked} value={row.variantId ?? ''}
                        onChange={(e) => setRowVariant(row.key, e.target.value || null)}
                        aria-label={`Variant for ${row.product.name}`}
                        className="w-full h-11 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-background px-3 text-xs font-medium text-slate-700 dark:text-neutral-300 focus:outline-none focus:ring-2 focus:ring-primary"
                      >
                        <option value="">Choose a buying option</option>
                        {row.product.variants.map((v) => (
                          <option key={v.id} value={v.id} disabled={Math.min(v.stockQuantity,row.product.stockQuantity)<row.product.moq}>
                            {v.variantName}: {v.variantValue} — {v.stockQuantity.toLocaleString()} in stock
                            {v.priceOverride != null ? ` @ ${formatPrice(v.priceOverride)}` : ''}
                            {Math.min(v.stockQuantity,row.product.stockQuantity)<row.product.moq ? ' (minimum unavailable)' : ''}
                          </option>
                        ))}
                      </select>
                    )}

                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <label
                          htmlFor={`qty-${row.key}`}
                          className="text-[10px] font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400 uppercase"
                        >
                          Quantity ({row.product.unit})
                        </label>
                        <Input
                          id={`qty-${row.key}`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder={String(row.product.moq)}
                          disabled={submitting||!!filing||locked} value={row.qtyText}
                          onChange={(e) => setRowQtyText(row.key, e.target.value)}
                          aria-invalid={!!error}
                          aria-label={`Quantity in ${row.product.unit} for ${row.product.name}`}
                          className="h-11 mt-0.5 text-sm font-bold rounded-xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800"
                        />
                      </div>
                      <div className="text-right pb-0.5">
                        <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-medium">
                          {error?'—':formatPrice(unitPrice)}/{row.product.unit}
                        </p>
                        <p className="text-sm font-black text-slate-900 dark:text-neutral-100">{error?'—':formatPrice(totalPrice)}</p>
                      </div>
                    </div>

                    {/* Volume tier strip — REAL tiers of THIS product */}
                    {variant?.priceOverride==null && row.product.priceTiers.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {row.product.priceTiers.map((t, i) => {
                          const quantity = rowQuantity(row)
                          const active =
                            Number.isFinite(quantity) &&
                            quantity >= t.minQty &&
                            (t.maxQty == null || quantity <= t.maxQty)
                          return (
                            <span
                              key={`${row.key}-tier-${i}`}
                              className={`text-[9px] font-bold rounded-md px-1.5 py-0.5 ${
                                active ? 'bg-primary text-white' : 'bg-slate-100 dark:bg-card text-slate-500 dark:text-neutral-400'
                              }`}
                            >
                              {t.minQty.toLocaleString()}
                              {t.maxQty != null ? `–${t.maxQty.toLocaleString()}` : '+'} {row.product.unit}: {formatPrice(t.pricePerUnit)}
                            </span>
                          );
                        })}
                        {savings ? (
                          <span className="text-[9px] font-bold rounded-md px-1.5 py-0.5 bg-emerald-50 text-emerald-700">
                            Save {savings.percent}% at {savings.from.toLocaleString()}–{savings.through.toLocaleString()} {row.product.unit}
                          </span>
                        ) : null}
                      </div>
                    )}

                    {row.stale&&<Button type="button" variant="outline" onClick={()=>void refreshRow(row)}>Load current terms</Button>}
                    {error ? (
                      <p className="text-[10px] font-bold text-primary bg-red-50 rounded-md px-2 py-1">{error}</p>
                    ) : null}
                    {variant && variant.priceOverride != null && !error ? (
                      <p className="text-[10px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                        Variant price: {formatPrice(variant.priceOverride)}/{row.product.unit} (this option has an explicit price override).
                      </p>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}

          {/* Totals */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 space-y-1.5">
            <div className="flex justify-between text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 font-medium">
              <span>Total quantity</span>
              <span className="font-bold text-slate-800 dark:text-neutral-200">{allValid?totalUnits:'—'}</span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-xs font-bold text-slate-800 dark:text-neutral-200">Goods estimate before delivery</span>
              <span className="text-lg font-black text-slate-900 dark:text-neutral-100">{allValid?formatPrice(grandTotal):'—'}</span>
            </div>
          </div>

          <Button
            onClick={handleSubmit}
            disabled={!!filing || locked || submitting || rows.length === 0 || !allValid}
            className="w-full min-h-11 font-bold rounded-2xl text-xs flex items-center justify-center gap-2 shadow-md"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Adding to cart…
              </>
            ) : (
              <>
                <ShoppingCart className="h-4 w-4" />
                Add {rows.length > 0 ? `${rows.length} line${rows.length === 1 ? '' : 's'} to cart` : 'to cart'}
              </>
            )}
          </Button>
          {rows.length > 0 && !allValid && (
            <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 text-center">
              Fix the highlighted lines to enable submit.
            </p>
          )}
        </section>
      </main>

      {/* Mobile sticky summary */}
      {rows.length > 0 && (
        <motion.div
          initial={{ y: 40 }}
          animate={{ y: 0 }}
          className="lg:hidden fixed inset-x-0 z-40 bg-white dark:bg-gray-900 border-t border-slate-200 dark:border-neutral-800 px-4 py-3 flex items-center justify-between gap-3 bottom-[calc(64px+env(safe-area-inset-bottom))]"
        >
          <div>
            <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-bold uppercase">Goods estimate before delivery</p>
            <p className="text-base font-black text-slate-900 dark:text-neutral-100">
              {allValid?formatPrice(grandTotal):'—'} <span className="text-[10px] font-medium text-slate-400 dark:text-neutral-500 dark:text-neutral-400">· {allValid?totalUnits:'—'}</span>
            </p>
          </div>
          <Button
            onClick={handleSubmit}
            disabled={!!filing || locked || submitting || !allValid}
            className="min-h-11 px-5 font-bold rounded-xl text-xs"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4 mr-1.5" />}
            Add to cart
          </Button>
        </motion.div>
      )}
    </div>
  )
}

export default BulkOrderFormPage
