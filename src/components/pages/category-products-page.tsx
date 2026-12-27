'use client'

import { useWebLocale } from '@/lib/web-locale'
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Slider } from '@/components/ui/slider'
import { PageLoader } from '@/components/ui/page-loader'
import { useNavigationStore } from '@/store/navigation-store'
import { useCategoryName } from '@/hooks/use-category-name'
import { useCurrencyStore } from '@/store/currency-store'
import { useCartStore } from '@/store/cart-store'
import { useAuthStore } from '@/store/auth-store'
import { toast } from 'sonner'
import {
  Search, Package, ShoppingCart, ArrowLeft, ChevronRight,
  MapPin, BadgeCheck, Star, Eye, SlidersHorizontal, X,
  MessageSquare, Clock,
} from 'lucide-react'

// t229: server pagination now owns page size (24/row page). The legacy
// client-windowing constant is kept only for the grid's skeleton count.
const ITEMS_PER_PAGE = 8

interface CategoryProduct {
  id: string
  name: string
  slug: string
  description: string
  base_price: number
  moq: number
  unit: string
  rating_avg: number
  stock: number
  discount_percent: number
  tags: string[]
  location: string
  supplier_id: string
  supplier_name: string
  supplier_slug: string
  supplier_verified: boolean
  images: { url: string }[]
  requiresVariant?: boolean
}

function normalizeApiProduct(raw: Record<string, unknown>): CategoryProduct {
  const supplier = raw.supplier as { companyName?: string; slug?: string; verified?: boolean } | undefined
  // t229g IMAGE FIX: /api/products image rows carry `imageUrl` (Prisma
  // ProductImage), never `url` — the old passthrough left every card on the
  // placeholder Package icon (owner's #1 complaint: broken product pictures).
  // Accept both shapes defensively, drop empties.
  const rawImages = raw.images as Array<{ url?: string; imageUrl?: string }> | undefined
  const images = Array.isArray(rawImages)
    ? rawImages
        .map((img) => ({ url: img.url ?? img.imageUrl ?? '' }))
        .filter((img) => img.url.length > 0)
    : []
  return {
    id: (raw.id as string) ?? '',
    name: (raw.name as string) ?? '',
    slug: (raw.slug as string) ?? '',
    description: (raw.description as string) ?? '',
    base_price: (raw.base_price as number) ?? (raw.basePrice as number) ?? 0,
    moq: (raw.moq as number) ?? 1,
    requiresVariant:Array.isArray(raw.variants) && raw.variants.length>0,
    unit: (raw.unit as string) ?? 'piece',
    rating_avg: (raw.rating_avg as number) ?? (raw.ratingAvg as number) ?? 0,
    stock: (raw.stock as number) ?? (raw.stockQuantity as number) ?? 0,
    discount_percent: (raw.discount_percent as number) ?? (raw.discountPercent as number) ?? 0,
    tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : [],
    location: (raw.location as string) ?? '',
    supplier_id: (raw.supplier_id as string) ?? (raw.supplierId as string) ?? '',
    supplier_name: (raw.supplier_name as string) ?? (supplier?.companyName ?? ''),
    supplier_slug: (raw.supplier_slug as string) ?? (supplier?.slug ?? ''),
    supplier_verified: (raw.supplier_verified as boolean) ?? (supplier?.verified ?? false),
    images,
  }
}

const CATEGORY_NAME_MAP: Record<string, string> = {
  'textiles-fabrics': 'Textiles & Fabrics',
  'agriculture-food': 'Agriculture & Food',
  'electronics': 'Electronics',
  'construction': 'Construction',
  'packaging': 'Packaging',
  'home-garden': 'Home & Garden',
  'gifts-crafts': 'Gifts & Crafts',
  'beauty-personal-care': 'Beauty & Personal Care',
  'promotional-items': 'Promotional Items',
  'garments': 'Garments',
  'spices': 'Spices',
  'mobile-accessories': 'Mobile Accessories',
  'led-lighting': 'LED Lighting',
  'automotive': 'Automotive',
  'sports-fitness': 'Sports & Fitness',
  'books-stationery': 'Books & Stationery',
  'toys': 'Toys',
  'jewelry': 'Jewelry',
  'medical-supplies': 'Medical Supplies',
  'furniture': 'Furniture',
  'industrial-parts': 'Industrial Parts',
}

const SUBCATEGORY_MAP: Record<string, string[]> = {
  'textiles-fabrics': ['All Parts', 'Cotton', 'Denim', 'Jute', 'Muslin', 'Terry Towels'],
  'agriculture-food': ['All Parts', 'Rice', 'Spices', 'Tea & Coffee', 'Frozen Fish', 'Honey'],
  'electronics': ['All Parts', 'Home Appliances', 'LED TVs', 'Solar Systems', 'Small Appliances'],
  'construction': ['All Parts', 'Cement', 'Steel', 'Tiles', 'Paint', 'Sanitary Ware'],
  'packaging': ['All Parts', 'Jute Bags', 'Cartons', 'Plastic Packaging', 'Glass Bottles'],
  'home-garden': ['All Parts', 'Ceramic Tiles', 'Toiletries', 'Plastic Products', 'Garden Tools'],
  'gifts-crafts': ['All Parts', 'Handicrafts', 'Jute Products', 'Embroidered Goods'],
  'beauty-personal-care': ['All Parts', 'Soap', 'Skincare', 'Hair Care', 'Fragrances'],
  'garments': ['All Parts', 'T-Shirts', 'Denim', 'Knitwear', 'Hoodies', 'Sportswear'],
  'automotive': ['All Parts', 'Parts', 'Accessories', 'Batteries', 'Tires'],
  'spices': ['All Parts', 'Turmeric', 'Chili', 'Ginger', 'Garam Masala', 'Herbal'],
  'mobile-accessories': ['All Parts', 'Phone Cases', 'Chargers', 'Cables', 'Earbuds'],
  'led-lighting': ['All Parts', 'LED Bulbs', 'Tube Lights', 'Panels', 'Street Lights'],
  'sports-fitness': ['All Parts', 'Equipment', 'Apparel', 'Footwear', 'Accessories'],
  'books-stationery': ['All Parts', 'Books', 'Notebooks', 'Pens', 'Office Supplies'],
  'toys': ['All Parts', 'Educational', 'Plush', 'Action Figures', 'Board Games'],
  'jewelry': ['All Parts', 'Gold', 'Silver', 'Pearl', 'Fashion', 'Handmade'],
  'medical-supplies': ['All Parts', 'Instruments', 'Disposables', 'Equipment', 'PPE'],
  'furniture': ['All Parts', 'Office', 'Home', 'Outdoor', 'Industrial', 'Custom'],
  'promotional-items': ['All Parts', 'Pens', 'Bags', 'Mugs', 'T-Shirts', 'Lanyards'],
  'industrial-parts': ['All Parts', 'Bearings & Bushings', 'Hydraulics', 'Pneumatics', 'Fasteners', 'Gear Systems'],
}

const CATEGORY_DESCRIPTIONS: Record<string, string> = {
  'textiles-fabrics': 'Premium Bangladeshi textiles — from heritage muslin to industrial denim and jute. Direct from mills across Dhaka, Narayanganj, and Khulna.',
  'agriculture-food': 'Farm-fresh agriculture and food products from Bangladesh — spices, rice, tea, frozen seafood, and honey, packed for export.',
  'electronics': 'Quality electronics and home appliances at wholesale prices — LED TVs, solar systems, small appliances, and accessories.',
  'construction': 'Building materials for every project — cement, steel, tiles, paint, sanitary ware, and more, direct from manufacturers.',
  'packaging': 'Complete packaging solutions — jute bags, cartons, plastic packaging, glass bottles, and labels for every industry.',
  'home-garden': 'Home and garden essentials — ceramic tiles, toiletries, plastic products, and garden tools at wholesale rates.',
  'gifts-crafts': 'Authentic Bangladeshi handicrafts — jute goods, embroidery, and seasonal decor that tell a story of heritage.',
  'beauty-personal-care': 'Personal care and beauty products — soap, skincare, hair care, and fragrances made with natural ingredients.',
  'garments': "Ready-made garments from Bangladesh — the world's second-largest garment exporter. Apparel at factory prices.",
  'automotive': 'Automotive parts and accessories for cars, bikes, and commercial vehicles, sourced from trusted suppliers.',
  'spices': 'Aromatic Bangladeshi spices — turmeric, chili, ginger, and blended masalas, milled and packed for export.',
  'mobile-accessories': 'Mobile accessories that move fast — cases, chargers, cables, earbuds, and power banks at bulk prices.',
  'led-lighting': 'Energy-efficient LED lighting — bulbs, tubes, panels, street lights, and decorative lighting for every space.',
  'sports-fitness': 'Sports and fitness equipment, apparel, and accessories for retailers, gyms, and clubs.',
  'books-stationery': 'Books, notebooks, pens, and office supplies — everything a stationery retailer needs, in one place.',
  'toys': 'Educational toys, plush, action figures, and outdoor play for retailers and distributors.',
  'jewelry': 'Fine and fashion jewelry — gold, silver, pearl, and handmade pieces with authentic craftsmanship.',
  'medical-supplies': 'Medical supplies and instruments — disposables, equipment, diagnostics, and PPE from verified suppliers.',
  'furniture': 'Furniture for office, home, and industry — made in Bangladesh, ready to ship.',
  'promotional-items': 'Promotional products for branding — pens, bags, mugs, t-shirts, and lanyards, customizable at scale.',
  'industrial-parts': 'Heavy-duty components and specialized machinery parts sourced directly from verified manufacturers. Designed for rigorous industrial applications with guaranteed quality standards.',
}

/* ─── Filter Sheet Component ─── */
interface FilterSheetProps {
  open: boolean
  onClose: () => void
  onApply: (filters: FilterState) => void
  initialFilters: FilterState
  products: CategoryProduct[]
}

interface FilterState {
  priceMin: number
  priceMax: number
  certifications: string[]
  maxMoq: number
}

const CERTS = ['ISO 9001', 'CE Certified', 'RoHS Compliant', 'UL Listed']

function FilterSheet({ open, onClose, onApply, initialFilters, products }: FilterSheetProps) {
  const { t } = useWebLocale()
  const [priceMin, setPriceMin] = useState(initialFilters.priceMin)
  const [priceMax, setPriceMax] = useState(initialFilters.priceMax)
  const [certifications, setCertifications] = useState<string[]>(initialFilters.certifications)
  const [maxMoq, setMaxMoq] = useState(initialFilters.maxMoq)

  const maxPrice = useMemo(() => {
    return 9999999
  }, [products])

  const maxMoqVal = useMemo(() => {
    return 9999999
  }, [products])

  const toggleCert = (cert: string) => {
    setCertifications((prev) =>
      prev.includes(cert) ? prev.filter((c) => c !== cert) : [...prev, cert]
    )
  }

  const handleReset = () => {
    setPriceMin(0)
    setPriceMax(maxPrice)
    setCertifications([])
    setMaxMoq(maxMoqVal)
  }

  const handleApply = () => {
    onApply({ priceMin, priceMax, certifications, maxMoq })
    onClose()
  }

  const filteredCount = useMemo(() => {
    return products.filter((p) => {
      if (p.base_price < priceMin || p.base_price > priceMax) return false
      if (maxMoq < maxMoqVal && p.moq > maxMoq) return false
      return true
    }).length
  }, [products, priceMin, priceMax, maxMoq, maxMoqVal])

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/40 z-40"
            onClick={onClose}
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            className="fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-900 rounded-t-2xl z-50 max-h-[90vh] overflow-y-auto"
          >
            {/* Drag handle */}
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-gray-300" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-800">
              <h3 className="text-base font-bold">{t("Filters")}</h3>
              <button
                onClick={handleReset}
                className="text-sm font-semibold text-primary"
              >
                {t("Reset")}
              </button>
            </div>

            <div className="px-4 py-4 space-y-6 pb-28">
              {/* Price Range */}
              <div>
                <h4 className="text-sm font-bold mb-3">{t("Price Range (USD)")}</h4>
                <div className="flex items-center gap-3 mb-3">
                  <div className="flex-1">
                    <label className="text-[10px] text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1 block">{t("Min")}</label>
                    <input
                      type="number"
                      value={priceMin}
                      onChange={(e) => setPriceMin(Number(e.target.value))}
                      className="w-full border border-gray-200 dark:border-gray-800 rounded-lg px-3 py-2 text-sm font-medium"
                    />
                  </div>
                  <span className="text-gray-400 dark:text-gray-500 dark:text-gray-400 mt-4">–</span>
                  <div className="flex-1">
                    <label className="text-[10px] text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-1 block">{t("Max")}</label>
                    <input
                      type="number"
                      value={priceMax}
                      onChange={(e) => setPriceMax(Number(e.target.value))}
                      className="w-full border border-gray-200 dark:border-gray-800 rounded-lg px-3 py-2 text-sm font-medium"
                    />
                  </div>
                </div>
                <Slider
                  min={0}
                  max={maxPrice}
                  step={10}
                  value={[priceMin, priceMax]}
                  onValueChange={([min, max]) => { setPriceMin(min); setPriceMax(max) }}
                  className="mt-1"
                />
              </div>

              {/* Recorded certifications */}
              <div>
                <h4 className="text-sm font-bold mb-3">{t("Recorded certifications")}</h4><p className="text-xs text-muted-foreground mb-2">{t("Supplier-listed certificates; confirm their validity before buying.")}</p>
                <div className="flex flex-wrap gap-2">
                  {CERTS.map((cert) => (
                    <button
                      key={cert}
                      onClick={() => toggleCert(cert)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                        certifications.includes(cert)
                          ? 'bg-primary text-white border-primary'
                          : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-800'
                      }`}
                    >
                      {cert}
                    </button>
                  ))}
                </div>
              </div>

              {/* Max MOQ */}
              <div>
                <h4 className="text-sm font-bold mb-3">{t("Max Minimum Order Quantity")}</h4>
                <div className="flex items-center gap-4">
                  <input type="number" min="0" step="0.01" aria-label={t("Maximum MOQ")} value={maxMoq}
                    onChange={e=>setMaxMoq(Number(e.target.value))} className="w-full border border-border px-3 py-2 rounded-lg"/>
                </div>
              </div>
            </div>

            {/* Show Results */}
            <div className="fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800 px-4 py-4">
              <Button
                onClick={handleApply}
                className="w-full bg-primary text-white font-bold h-12 rounded-xl text-sm"
              >
                {t("Apply filters to catalog")}
              </Button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

/* ═══ Page Component ─────────────────────────────────────────────── */
export function CategoryProductsPage({ pageParams: _pageParams }: { pageParams?: Record<string, string> }) {
  const { t } = useWebLocale()
  const { navigate, goBack, pageParams: storeParams } = useNavigationStore()
  const { formatPrice } = useCurrencyStore()
  const { addItem } = useCartStore()
  const { isAuthenticated } = useAuthStore()

  const pageParams = _pageParams || storeParams || {}
  const categorySlug = pageParams.category === 'all' ? '' : (pageParams.category || '')
  const saved = typeof window !== 'undefined' && history.state?.catalogFilter?.slug===categorySlug ? history.state.catalogFilter : null
  const categoryName = useCategoryName(
    categorySlug,
    CATEGORY_NAME_MAP[categorySlug] ||
      (pageParams.category && pageParams.category !== 'all' ? pageParams.category : 'All Products')
  )
  type CategoryNode = { slug: string; name: string; children?: CategoryNode[] }
  const [children, setChildren] = useState<CategoryNode[]>([])
  const subcategories = ['All products', ...children.map(c => c.name)]
  useEffect(() => {
    const c = new AbortController()
    setChildren([])
    fetch('/api/categories', {signal:c.signal}).then(r=>r.json()).then(data=>{
      const find = (nodes: CategoryNode[]): CategoryNode | undefined => {
        for (const node of nodes) {
          if (node.slug === categorySlug) return node
          const hit = find(node.children || [])
          if (hit) return hit
        }
      }
      if (!c.signal.aborted && Array.isArray(data.data)) setChildren(find(data.data)?.children || [])
    }).catch(()=>{})
    return ()=>c.abort()
  }, [categorySlug])
  const categoryDescription =
    CATEGORY_DESCRIPTIONS[categorySlug] ||
    'Explore wholesale products and compare supplier offers.'

  const [searchQuery, setSearchQuery] = useState<string>(saved?.search || '')
  const [sortBy, setSortBy] = useState<string>(saved?.sort || 'popular')
  const [activeSubFilter, setActiveSubFilter] = useState<number>(saved?.sub || 0)
  const [allProducts, setAllProducts] = useState<CategoryProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [retry, setRetry] = useState(0)
  // t229: TRUE server-paginated endless scroll. The old code one-shotted
  // `limit=100` and windowed client-side — categories with >100 products were
  // silently truncated at the server cap. Now each scroll-in appends the next
  // SERVER page (24 rows), so the feed keeps growing as long as the catalog has
  // products — social-media style — with the Load More button kept as a
  // keyboard / no-observer fallback.
  const [serverPage, setServerPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const [filters, setFilters] = useState<FilterState>(saved?.filters || {
    priceMin: 0,
    priceMax: 9999999,
    certifications: [],
    maxMoq: 9999999,
  })

  useEffect(()=>{
    // Preserve list controls on browser Back without putting private state
    // into a shared URL. New history entries start with the default filters.
    if (useNavigationStore.getState().currentPage !== 'category-products') return
    if (new URLSearchParams(location.search).get('page') !== 'category-products') return
    history.replaceState({...history.state,catalogFilter:{slug:categorySlug,search:searchQuery,sort:sortBy,sub:activeSubFilter,filters}},'',location.href)
  },[categorySlug,searchQuery,sortBy,activeSubFilter,filters])

  // All sorting and filtering is applied to the complete catalog by the
  // server before pagination. A filter/sort change aborts its previous run.
  const [query, setQuery] = useState(searchQuery)
  useEffect(() => { const t = setTimeout(() => setQuery(searchQuery), 200); return () => clearTimeout(t) }, [searchQuery])
  const filterKey = useMemo(() => {
    const q = new URLSearchParams({limit:'24'})
    const selected = children[activeSubFilter-1]?.slug || categorySlug
    if (selected) q.set('category',selected)
    if (query.trim()) q.set('search',query.trim())
    if (filters.priceMin > 0) q.set('minPrice',String(filters.priceMin))
    if (filters.priceMax < 9999999) q.set('maxPrice',String(filters.priceMax))
    if (filters.maxMoq < 9999999) q.set('maxMoq',String(filters.maxMoq))
    for (const cert of filters.certifications) q.append('certification',cert)
    q.set('sortBy', ['price_low','price_high'].includes(sortBy) ? 'basePrice' : sortBy === 'rating' ? 'ratingAvg' : sortBy === 'newest' ? 'createdAt' : 'soldCount')
    q.set('sortOrder',sortBy === 'price_low' ? 'asc' : 'desc')
    return q.toString()
  }, [children,activeSubFilter,categorySlug,query,filters,sortBy])
  const currentFilter = useRef(filterKey)
  currentFilter.current = filterKey
  const paging = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setLoadError(''); setServerPage(1); setTotalPages(1); setAllProducts([]); setLoadingMore(false)
    fetch('/api/products?' + filterKey + '&page=1',{signal:controller.signal}).then(async res=>{
      if (!res.ok) throw Error('Could not load products')
      const data = await res.json()
      if (controller.signal.aborted) return
      setAllProducts((data.data || []).map(normalizeApiProduct))
      setTotalPages(Number(data.pagination?.totalPages)||1)
    }).catch(()=>{if (!controller.signal.aborted) setLoadError('Could not load products. Try again.')})
      .finally(()=>{if (!controller.signal.aborted) setLoading(false)})
    return ()=>controller.abort()
  },[filterKey,retry])
  const loadMorePages = useCallback(async ()=>{
    if (loading || paging.current || serverPage >= totalPages) return
    const launched = filterKey
    paging.current = true; setLoadingMore(true)
    try {
      const res = await fetch('/api/products?'+launched+'&page='+(serverPage+1))
      if(!res.ok) throw Error('Page')
      const data = await res.json()
      if (currentFilter.current !== launched) return
      setAllProducts(prev => {
        const seen = new Set(prev.map(p=>p.id))
        return [...prev,...(data.data || []).map(normalizeApiProduct).filter((p:CategoryProduct)=>!seen.has(p.id))]
      })
      setServerPage(serverPage+1)
      setTotalPages(Number(data.pagination?.totalPages)||1)
    } catch {}
    finally {paging.current=false; if(currentFilter.current===launched) setLoadingMore(false)}
  },[filterKey,loading,serverPage,totalPages])
  const categoryProducts = allProducts

  const visibleProducts = categoryProducts
  const hasMore = serverPage < totalPages

  // t223/t229: social-media-style infinite scroll — when the sentinel at the
  // end of the grid scrolls into view, append the next SERVER page. The Load
  // More button stays as a keyboard/no-JS observer fallback, and the observer
  // re-arms on every filter/sort change.
  // t229d: jump-proofing — a fast scroll (End key, scrollbar drag, anchor
  // jump) can skip the sentinel's intersection transitions entirely and land
  // in the footer below it, where the observer never fires. A passive scroll
  // listener recomputes the geometric condition on every scroll event so
  // jumps are caught too; loadMorePages' own guards prevent duplicates.
  useEffect(() => {
    if (!hasMore || loading) return
    const el = sentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMorePages()
        }
      },
      { rootMargin: '400px 0px' },
    )
    observer.observe(el)
    const onScroll = () => {
      // Sentinel above or near the viewport bottom (400px lead) → append.
      if (el.getBoundingClientRect().top <= window.innerHeight + 400) {
        void loadMorePages()
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    // A jump may have already happened before this listener attached —
    // check the current position once on arm.
    onScroll()
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll)
    }
  }, [hasMore, loading, loadMorePages])

  const handleAddToCart = useCallback(
    async (product: CategoryProduct) => {
      // t197 ACCOUNT WALL — a guest never grows a cart (PDP parity).
      if (!useAuthStore.getState().isAuthenticated) {
        toast.error('Sign in to add products to your cart')
        navigate('login')
        return
      }
      if (product.requiresVariant) { navigate('product-detail',{productId:product.id});return }
      if (!(await addItem({
        id: `cart-${product.id}-${Date.now()}`,
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        productImage: product.images[0]?.url ?? null,
        variantId: null,
        variantName: null,
        variantValue: null,
        quantity: product.moq,
        unitPrice: product.base_price,
        totalPrice: product.base_price * product.moq,
        moq: product.moq,
        maxOrderQty: null,
        supplierId: product.supplier_id,
        supplierName: product.supplier_name,
        supplierSlug: product.supplier_slug,
        unit: product.unit,
        weightKg: (product as { weightKg?: number | null }).weightKg ?? null,
        priceTiers: [],
      }))) return
    },
    [addItem]
  )

  // Featured product = highest rated
  const featuredProduct = useMemo(() => {
    if (allProducts.length === 0) return null
    return [...allProducts].sort((a, b) => b.rating_avg - a.rating_avg)[0]
  }, [allProducts])

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-24 md:pb-8"
    >
      {/* Header */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 sticky top-0 z-30">
        <div className="flex items-center gap-3 px-4 md:px-6 py-3 max-w-7xl mx-auto">
          <button onClick={goBack} className="p-1.5 rounded-lg hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition-colors md:hidden">
            <ArrowLeft className="h-5 w-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex-1 min-w-0">
            {/* Breadcrumb */}
            <div className="flex items-center gap-1 text-[10px] text-gray-400 dark:text-gray-500 dark:text-gray-400">
              <span>{t("Home")}</span>
              <ChevronRight className="h-3 w-3" />
              <span>{t("Categories")}</span>
              <ChevronRight className="h-3 w-3" />
              <span className="text-gray-600 dark:text-gray-400 dark:text-gray-500 font-medium truncate">{categoryName}</span>
            </div>
          </div>
        </div>

        {/* Search */}
        <div className="px-4 md:px-6 pb-3 max-w-7xl mx-auto">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search in ${categoryName}...`}
              className="pl-9 h-10 text-sm rounded-xl border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-950"
            />
          </div>
        </div>
      </div>

      <div className="px-4 md:px-6 pt-4 md:pt-6 max-w-7xl mx-auto">
        {/* Category title + description */}
        <div className="mb-4">
          <h1 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-gray-100">{categoryName}</h1>
          <p className="text-xs md:text-sm text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-1 leading-relaxed">{categoryDescription}</p>
        </div>

        {/* Subcategory filter pills */}
        <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide mb-4 -mx-4 px-4 md:mx-0 md:px-0">
          {subcategories.map((sub, i) => (
            <button
              key={sub}
              onClick={() => setActiveSubFilter(i)}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors flex-shrink-0 ${
                i === activeSubFilter
                  ? 'bg-primary text-white'
                  : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-800'
              }`}
            >
              {sub}
            </button>
          ))}
        </div>

        {/* Featured product hero card */}
        {!loading && featuredProduct && (
          <div className="mb-4 rounded-2xl overflow-hidden border border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm md:flex">
            <div className="relative md:w-1/2">
              <Badge className="absolute top-3 left-3 bg-amber-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-md z-10">
                {t("★ Featured")}
              </Badge>
              <div className="h-44 md:h-full bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center">
                {featuredProduct.images[0]?.url ? (
                  <img
                    src={featuredProduct.images[0].url}
                    alt={featuredProduct.name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Package className="h-16 w-16 text-gray-300" />
                )}
              </div>
            </div>
            <div className="p-4 md:w-1/2 md:p-6">
              <p className="text-[10px] font-bold text-primary uppercase tracking-wider mb-1">
                {activeSubFilter > 0 ? subcategories[activeSubFilter] : categoryName}
              </p>
              <h2 className="text-base font-bold text-gray-900 dark:text-gray-100 leading-snug mb-1">
                {featuredProduct.name}
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 line-clamp-2 mb-3">{featuredProduct.description}</p>
              <div className="text-xl font-bold text-primary mb-3">
                {formatPrice(featuredProduct.base_price)}
                <span className="text-sm font-normal text-gray-500 dark:text-gray-400 dark:text-gray-500 ml-1">/ {featuredProduct.unit}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 mb-3 text-xs text-gray-600 dark:text-gray-400 dark:text-gray-500">
                <div className="flex items-center gap-1.5">
                  <Package className="h-3.5 w-3.5 text-orange-500" />
                  <span>{t("MOQ:")}{" "}{featuredProduct.moq} {featuredProduct.unit}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-primary/80" />
                  <span>{t("Delivery quoted at checkout")}</span>
                </div>
              </div>
              <Button
                onClick={() => {
                  if (!isAuthenticated) {
                    navigate('login')
                    return
                  }
                  navigate('product-detail', { productId: featuredProduct.id })
                }}
                className="w-full bg-primary text-white font-bold h-11 rounded-xl text-sm"
              >
                <MessageSquare className="h-4 w-4 mr-2" />
                {t("Request Quote")}
              </Button>
            </div>
          </div>
        )}

        {/* Loading state for featured */}
        {loading && <PageLoader />}

        {/* Sort bar */}
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">
            {t("All Products")}
            {!loading && (
              <span className="ml-2 text-gray-400 dark:text-gray-500 dark:text-gray-400 font-normal text-xs">
                {t("Sort by: Popular ↓")}
              </span>
            )}
          </h3>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="text-xs border border-gray-200 dark:border-gray-800 rounded-lg px-2 py-1 bg-white dark:bg-gray-900"
          >
            <option value="popular">{t("Popular")}</option>
            <option value="price_low">{t("Price: Low–High")}</option>
            <option value="price_high">{t("Price: High–Low")}</option>
            <option value="rating">{t("Top Rated")}</option>
            <option value="newest">{t("Newest")}</option>
          </select>
        </div>

        {/* Product grid */}
        {loading ? (
          <PageLoader />
        ) : loadError ? (
          <div role="alert" className="py-12 text-center space-y-4"><p>{loadError}</p><Button variant="outline" onClick={()=>setRetry(n=>n+1)}>{t("Retry")}</Button></div>
        ) : categoryProducts.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Package className="h-12 w-12 text-gray-300 mb-3" />
            <h3 className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">{t("No products found")}</h3>
            <p className="text-xs text-gray-400 dark:text-gray-500 dark:text-gray-400 mb-4">{t("Try adjusting your filters or search term")}</p>
            <Button
              variant="outline"
              size="sm"
              className="text-xs text-primary border-primary"
              onClick={() => {
                setSearchQuery('')
                setActiveSubFilter(0)
                setFilters({ priceMin: 0, priceMax: 9999999, certifications: [], maxMoq: 9999999 })
              }}
            >
              {t("Clear Filters")}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {visibleProducts.map((product, idx) => (
              <motion.div
                key={product.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.03 }}
              >
                <Card
                  className="overflow-hidden border border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 cursor-pointer hover:shadow-md transition-shadow"
                  onClick={() => navigate('product-detail', { productId: product.id })}
                >
                  <CardContent className="p-0">
                    {/* Image */}
                    <div className="relative aspect-square bg-gray-100 dark:bg-gray-900 flex items-center justify-center">
                      {product.images[0]?.url ? (
                        <img
                          src={product.images[0].url}
                          alt={product.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Package className="h-8 w-8 text-gray-300" />
                      )}
                      {product.discount_percent > 0 && (
                        <div className="absolute top-1.5 left-1.5 bg-primary text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
                          -{product.discount_percent}%
                        </div>
                      )}
                    </div>
                    {/* Info */}
                    <div className="p-2.5">
                      <h3 className="text-xs font-semibold text-gray-900 dark:text-gray-100 line-clamp-2 leading-snug mb-1">
                        {product.name}
                      </h3>
                      <p className="text-[10px] text-gray-400 dark:text-gray-500 dark:text-gray-400 mb-1">
                        {t("MOQ:")}{" "}{product.moq} {product.unit}
                      </p>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-primary">
                          {formatPrice(product.base_price)} / {product.unit}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            handleAddToCart(product)
                          }}
                          className="p-1.5 rounded-lg bg-gray-100 dark:bg-gray-900 hover:bg-primary hover:text-white transition-colors"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          navigate('product-detail', { productId: product.id })
                        }}
                        className="mt-2 w-full text-center text-xs font-semibold text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-800 rounded-lg py-1.5 hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 transition-colors flex items-center justify-center gap-1"
                      >
                        {t("MOQ")}
                        <span className="text-primary font-bold">{product.moq}</span>
                        <span className="text-gray-400 dark:text-gray-500 dark:text-gray-400">{t("View")}</span>
                      </button>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>
        )}

        {/* Infinite-scroll sentinel + Load More fallback */}
        {!loading && hasMore && (
          <>
            <div ref={sentinelRef} className="h-px" aria-hidden />
            <div className="mt-5 flex justify-center">
              <Button
                variant="outline"
                disabled={loadingMore}
                className="text-primary border-primary font-semibold text-sm px-8"
                onClick={() => void loadMorePages()}
              >
                {loadingMore ? 'Loading…' : 'Load More Products'}
              </Button>
            </div>
          </>
        )}
      </div>

      {/* Floating Filters Button */}
      {!loading && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-30">
          <button
            onClick={() => setFilterOpen(true)}
            className="flex items-center gap-2 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 font-semibold text-sm px-5 py-2.5 rounded-full shadow-lg border border-gray-200 dark:border-gray-800"
          >
            <SlidersHorizontal className="h-4 w-4" />
            {t("Filters")}
            {(filters.certifications.length > 0 || filters.maxMoq < 9999999 || filters.priceMin > 0) && (
              <span className="bg-primary text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                !
              </span>
            )}
          </button>
        </div>
      )}

      {/* Filter Bottom Sheet */}
      <FilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        onApply={setFilters}
        initialFilters={filters}
        products={allProducts}
      />
    </motion.div>
  )
}
