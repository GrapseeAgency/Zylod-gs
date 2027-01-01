'use client';

/**
 * Inventory management (Task 50-a) — consumes the REAL GET /api/supplier/inventory
 * shape (products with nested variants; the old page read data.items of a
 * payload that never existed and expected {sku,title,stock,location}), and
 * quick-adjust actually works now: PATCH {updates:[{productId|variantId, delta|
 * newQuantity}]} with ownership verified server-side and exact persisted receipts.
 * Current inventory is reloaded after confirmed or uncertain outcomes.
 *
 * Task 79: every low-stock judgment here honors the SELLER-TUNED
 * products.stockAlertThreshold (inline "Alert at" editor per row; null falls
 * back to the platform default). The old hardcoded ≤20 is gone.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft, AlertTriangle, Box, Package, RefreshCw, Plus, Minus,
  ChevronDown, ChevronRight, CheckCircle2, LogIn,
} from 'lucide-react';
import { toast } from 'sonner';
import { useNavigationStore } from '@/store/navigation-store';
import {OwnedStockWorkspace} from './owned-stock-workspace'
import { useAuthStore } from '@/store/auth-store';
import { useInventoryAdjustment, InventoryAdjustmentRecovery, inventoryPurchaseUnit } from '@/lib/inventory-adjustment-client';
import { explicitWholesaleHundredths } from '@/lib/explicit-wholesale-decimal';
import { useRealtimeRoom, type RealtimeRoomMessage } from '@/hooks/use-realtime-room';

interface ApiVariant {
  id: string;
  variantName: string;
  variantValue: string;
  sku: string | null;
  stockQuantity: number;
  priceOverride: number | null;
}

interface ApiInventoryProduct {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  bundleSize: number | null;
  inventoryRevision: number;
  stockQuantity: number;
  moq: number;
  thumbnailUrl: string | null;
  isActive: boolean;
  isApproved: boolean;
  updatedAt: string;
  stockAlertThreshold: number | null;
  category: { name: string } | null;
  variants: ApiVariant[];
}

interface ApiSummary {
  totalSkus: number;
  totalVariantSkus: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalInventoryUnits: number;
}

/** Platform default for products whose seller never tuned their alert line. */
const LOW_STOCK_FALLBACK = 20;

/** The low-stock line for a product: seller-tuned threshold, else default. */
function alertLineFor(p: Pick<ApiInventoryProduct, 'stockAlertThreshold'>): number {
  return p.stockAlertThreshold ?? LOW_STOCK_FALLBACK;
}

function isLowStock(p: Pick<ApiInventoryProduct, 'stockQuantity' | 'stockAlertThreshold'>): boolean {
  return p.stockQuantity > 0 && p.stockQuantity <= alertLineFor(p);
}

function StockChip({ quantity, unit, alertLine }: { quantity: number; unit?: string; alertLine?: number }) {
  if (quantity <= 0) {
    return (
      <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-red-50 text-red-600 border border-red-100">
        Out of stock
      </span>
    );
  }
  if (alertLine !== undefined && quantity <= alertLine) {
    return (
      <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-100">
        Low · {quantity} {unit}
      </span>
    );
  }
  if (alertLine === undefined && quantity <= LOW_STOCK_FALLBACK) {
    return (
      <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-100">
        Low · {quantity} {unit}
      </span>
    );
  }
  return (
    <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-100">
      In stock · {quantity} {unit}
    </span>
  );
}

export function InventoryManagementPage(){
 const isSeller=useAuthStore(s=>s.isAuthenticated&&s.user?.userType==='supplier')
 const [legacy,change]=useState(false)
 return isSeller&&!legacy?<OwnedStockWorkspace onLegacy={()=>change(true)}/>:<LegacyInventoryManagementPage/>
}
function LegacyInventoryManagementPage() {
  const { goBack, navigate } = useNavigationStore();
  const token = useAuthStore((s) => s.token);
  const adjustment=useInventoryAdjustment();

  const [items, setItems] = useState<ApiInventoryProduct[]>([]);
  const [summary, setSummary] = useState<ApiSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // per-target single-flight + set-to-value inputs
  const [actingKey, setActingKey] = useState('');
  const [setValueInputs, setSetValueInputs] = useState<Record<string, string>>({});
  const [countRevisions,setCountRevisions]=useState<Record<string,number>>({});
  const [thresholdInputs, setThresholdInputs] = useState<Record<string, string>>({});
  const seqRef = useRef(0);

  const fetchInventory = useCallback(async (background = false) => {
    const seq = ++seqRef.current;
    if (background) setRefreshing(true);
    else {
      setLoading(true);
      setError('');
    }
    try {
      const res = await fetch('/api/supplier/inventory', {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',cache:'no-store',
      });
      if (seq !== seqRef.current) return;
      if (res.status === 401 || res.status === 403) {
        setNeedsAuth(true);
        setItems([]);
        setSummary(null);
        return;
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const message = json?.error || `Failed to load inventory (HTTP ${res.status})`;
        setError(message);
        return;
      }
      setItems(Array.isArray(json.data?.items) ? json.data.items : []);
      setSummary(json.data?.summary ?? null);
      setNeedsAuth(false);
    } catch {
      if (seq !== seqRef.current) return;
      setError('Network error while loading inventory. Check your connection and retry.');
    } finally {
      if (seq === seqRef.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [token]);

  useEffect(() => {
    fetchInventory();
  }, [fetchInventory]);

  // ─── Real-time (Task 51-a): live-apply cross-session stock truth ───
  // Product rooms are PUBLIC (no token). The socket service allows 10
  // subscribes/min per socket, so the hook (and this list) caps at 8 rooms —
  // rows beyond that still stay fresh through the Refresh button / refetch.
  // A valid event triggers a read of the actual count and inventory revision.
  const liveRooms = useMemo(
    () => items.slice(0, 8).map((p) => `product:${p.id}`),
    [items]
  );

  const liveRefreshTimer=useRef<ReturnType<typeof setTimeout>|null>(null)
  useEffect(()=>()=>{if(liveRefreshTimer.current)clearTimeout(liveRefreshTimer.current)},[])
  const handleLiveInventory=useCallback((msg:RealtimeRoomMessage)=>{
    if(!['inventory:updated','product:stock'].includes(msg.event))return
    const d=msg.data as Record<string,unknown>|null
    if(!d||typeof d.productId!=='string'||typeof d.stockQuantity!=='number'||!Number.isFinite(d.stockQuantity)||d.stockQuantity<0)return
    // A stock push may omit the authoritative revision. Refresh actual
    // count and revision together rather than attaching old state to a push.
    if(liveRefreshTimer.current)clearTimeout(liveRefreshTimer.current)
    liveRefreshTimer.current=setTimeout(()=>{liveRefreshTimer.current=null;void fetchInventory(true)},200)
  },[fetchInventory])

  useRealtimeRoom(needsAuth ? [] : liveRooms, { onEvent: handleLiveInventory });

  // Keep the summary chips consistent with the rows they summarize while live
  // events mutate stock (formula mirrors GET /api/supplier/inventory exactly,
  // including the per-product alert line).
  useEffect(() => {
    setSummary({
      totalSkus: items.length,
      totalVariantSkus: items.reduce((acc, p) => acc + p.variants.length, 0),
      lowStockCount: items.filter(isLowStock).length,
      outOfStockCount: items.filter((p) => p.stockQuantity <= 0).length,
      totalInventoryUnits: items.reduce((acc, p) => acc + p.stockQuantity, 0),
    });
  }, [items]);

  // Capture the revision when an absolute count draft is first entered.
  // Live updates or refreshes must not rebase that draft onto a newer count.
  const changeCountDraft=(key:string,value:string,revision:number)=>{
    setSetValueInputs(prev=>({...prev,[key]:value}))
    setCountRevisions(prev=>{
      if(!value.trim()){const next={...prev};delete next[key];return next}
      return {...prev,[key]:prev[key]??revision}
    })
  }
  const clearCountDraft=(key:string)=>changeCountDraft(key,'',0)
  const applyStockUpdate=async(target:{productId:string}|{variantId:string},change:{delta?:number;newQuantity?:number;expectedInventoryRevision?:number})=>{
    const key='productId' in target?`p:${target.productId}`:`v:${target.variantId}`
    if(actingKey||adjustment.busy)return
    setActingKey(key)
    try{
      const result=await adjustment.submit([{...target,...change}])
      if(result.ok){toast.success(result.message);if(change.newQuantity!==undefined)clearCountDraft(key)}
      else{
        toast.error(result.message)
        if(result.status===409&&change.newQuantity!==undefined&&!result.message.includes('pending')&&!result.message.includes('intent'))clearCountDraft(key)
      }
      // Always show the actually current stock rather than a guessed rollback
      // or an old receipt's absolute count after subsequent sales.
      await fetchInventory(true)
    }finally{setActingKey('')}
  }
  const submitSetValue=(target:{productId:string}|{variantId:string})=>{
    const key='productId' in target?`p:${target.productId}`:`v:${target.variantId}`
    const n=explicitWholesaleHundredths(setValueInputs[key]??'',Number.MAX_SAFE_INTEGER/100)
    const revision=countRevisions[key]
    if(n===null){toast.error('Enter an exact nonnegative count with up to two decimal places.');return}
    if(revision===undefined){toast.error('Reload and enter the observed count again.');return}
    void applyStockUpdate(target,{newQuantity:n/100,expectedInventoryRevision:revision})
  }
  const submitThresholdValue=async(productId:string,value:number|null)=>{
    if(actingKey||adjustment.busy)return
    const key=`p:${productId}`;setActingKey(key)
    try{
      const result=await adjustment.submit([{productId,stockAlertThreshold:value}])
      if(result.ok){toast.success(result.message);setThresholdInputs(prev=>({...prev,[key]:''}))}
      else toast.error(result.message)
      await fetchInventory(true)
    }finally{setActingKey('')}
  }
  const submitThreshold=(productId:string)=>{
    const n=explicitWholesaleHundredths(thresholdInputs[`p:${productId}`]??'',1_000_000)
    if(n===null){toast.error('Enter an exact nonnegative alert threshold with up to two decimal places.');return}
    void submitThresholdValue(productId,n/100)
  }
  const recoverAdjustment=async()=>{
    const result=await adjustment.recover()
    if(result.ok){toast.success(result.message);setSetValueInputs({});setCountRevisions({});setThresholdInputs({})}
    else toast.error(result.message)
    await fetchInventory(true)
  }

  const totalUnits = summary?.totalInventoryUnits ?? items.reduce((acc, p) => acc + p.stockQuantity, 0);
  const lowStock = summary?.lowStockCount ?? items.filter(isLowStock).length;
  const outOfStock = summary?.outOfStockCount ?? items.filter((p) => p.stockQuantity <= 0).length;
  const customAlerts = items.filter((p) => p.stockAlertThreshold != null).length;

  if (needsAuth) {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-20 md:pb-8">
        <div className="md:hidden sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-3 flex items-center gap-3">
          <button onClick={goBack} aria-label="Go back" className="min-h-11 min-w-11 p-2 hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 rounded-full flex items-center justify-center">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">Inventory Management</h1>
        </div>
        <div className="p-4 max-w-3xl mx-auto md:p-6 md:pt-10">
          <div className="bg-white dark:bg-gray-900 p-6 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm text-center space-y-4">
            <LogIn className="w-8 h-8 text-gray-400 dark:text-gray-500 dark:text-gray-400 mx-auto" />
            <p className="text-sm text-gray-700 dark:text-gray-300">Sign in as a supplier to manage your inventory.</p>
            <button
              onClick={() => navigate('login')}
              className="min-h-11 px-4 bg-primary text-white rounded-lg text-sm font-medium"
            >
              Sign in
            </button>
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
      className="overflow-x-hidden min-h-screen bg-gray-50 dark:bg-gray-950 pb-20 md:pb-8"
    >
      <div className="sticky top-0 z-10 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-3 flex items-center justify-between md:hidden">
        <div className="flex items-center gap-3">
          <button onClick={goBack} aria-label="Go back" className="min-h-11 min-w-11 p-2 hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 rounded-full flex items-center justify-center">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <h1 className="text-lg font-bold text-gray-900 dark:text-gray-100">Inventory Management</h1>
        </div>
      </div>

      <div className="p-4 md:max-w-5xl md:mx-auto md:p-6 md:pb-8">
        <InventoryAdjustmentRecovery pending={adjustment.pending} busy={adjustment.busy} storageError={adjustment.storageError} onRecover={()=>void recoverAdjustment()} />
        <div className="hidden md:flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Inventory Management</h1>
          <button
            onClick={() => fetchInventory(true)}
            disabled={refreshing}
            className="min-h-11 px-4 border border-gray-200 dark:border-gray-800 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 flex items-center gap-2 hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {error && (
          <div className="mb-4 bg-red-50 border border-red-100 rounded-xl px-4 py-3 flex items-start gap-2" role="alert">
            <AlertTriangle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
            <div className="text-sm text-red-700">
              {error}
              <button onClick={() => fetchInventory()} className="block mt-1 underline font-medium">
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Real summary chips from the API (products; variant SKUs counted separately) */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <div className="bg-white dark:bg-gray-900 p-3 md:p-4 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm flex flex-col justify-between">
            <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 dark:text-gray-500 mb-2">
              <Package className="w-4 h-4" />
              <span className="text-xs font-medium">Total SKUs</span>
            </div>
            <p className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-gray-100">{summary?.totalSkus ?? items.length}</p>
            {summary && summary.totalVariantSkus > 0 && (
              <p className="text-[10px] text-gray-400 dark:text-gray-500 dark:text-gray-400 mt-1">+{summary.totalVariantSkus} variant SKUs</p>
            )}
          </div>
          <div className="bg-white dark:bg-gray-900 p-3 md:p-4 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm flex flex-col justify-between">
            <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400 dark:text-gray-500 mb-2">
              <Box className="w-4 h-4" />
              <span className="text-xs font-medium">Total Units</span>
            </div>
            <p className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-gray-100">{totalUnits}</p>
          </div>
          <div className="bg-amber-50 p-3 md:p-4 rounded-xl border border-amber-100 flex flex-col justify-between">
            <div className="flex items-center gap-2 text-amber-600 mb-2">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-xs font-medium" title={customAlerts > 0 ? `${customAlerts} of ${items.length} products use a custom alert line` : 'Using the platform default alert line (≤20)'}>
                Low stock{customAlerts > 0 ? ` · ${customAlerts} custom` : ' (≤20 default)'}
              </span>
            </div>
            <p className="text-2xl md:text-3xl font-bold text-amber-700">{lowStock}</p>
          </div>
          <div className="bg-red-50 p-3 md:p-4 rounded-xl border border-red-100 flex flex-col justify-between">
            <div className="flex items-center gap-2 text-red-600 mb-2">
              <RefreshCw className="w-4 h-4" />
              <span className="text-xs font-medium">Out of Stock</span>
            </div>
            <p className="text-2xl md:text-3xl font-bold text-red-700">{outOfStock}</p>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden mt-4 md:mt-6">
          <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center">
            <h2 className="font-semibold text-gray-900 dark:text-gray-100">Stock Levels</h2>
            <span className="text-[10px] text-gray-400 dark:text-gray-500 dark:text-gray-400">Quick edits apply instantly to your real stock</span>
          </div>

          <div className="max-h-[70vh] overflow-y-auto scrollbar-thin">
            {loading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="p-4 border border-gray-100 dark:border-gray-800 rounded-xl animate-pulse space-y-2">
                    <div className="h-4 bg-gray-200 rounded w-1/2" />
                    <div className="h-3 bg-gray-200 rounded w-1/4" />
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="p-10 text-center">
                <Package className="w-8 h-8 text-gray-300 mx-auto mb-3" />
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">No inventory yet</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-1">
                  Your stock levels appear here once you create products. Publish your first listing to get started.
                </p>
                <button
                  onClick={() => navigate('seller-add-product')}
                  className="mt-4 min-h-11 px-4 bg-primary text-white rounded-lg text-sm font-medium"
                >
                  Add a product
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {items.map((product) => {
                  const key = `p:${product.id}`;
                  const isExpanded = expanded[product.id] ?? false;
                  return (
                    <li key={product.id}>
                      {/* Product row */}
                      <div className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? 'Hide variants' : 'Show variants'}
                              onClick={() => setExpanded((prev) => ({ ...prev, [product.id]: !isExpanded }))}
                              disabled={product.variants.length === 0}
                              className="min-h-11 min-w-8 flex items-center justify-center text-gray-500 dark:text-gray-400 dark:text-gray-500 disabled:opacity-0"
                            >
                              {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </button>
                            <div className="min-w-0">
                              <h3 className="font-medium text-gray-900 dark:text-gray-100 text-sm line-clamp-1">{product.name}</h3>
                              <p className="text-[11px] text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-0.5">
                                {product.category?.name ?? 'Uncategorized'}
                                {product.sku ? ` · SKU ${product.sku}` : ''}
                                {product.variants.length > 0 ? ` · ${product.variants.length} variant${product.variants.length === 1 ? '' : 's'}` : ''}
                              </p>
                              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                <StockChip quantity={product.stockQuantity} unit={inventoryPurchaseUnit(product)} alertLine={alertLineFor(product)} />
                                {product.stockAlertThreshold != null && (
                                  <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-violet-50 text-violet-700 border border-violet-100" title="This product uses its own low-stock alert line">
                                    Alert at ≤{product.stockAlertThreshold} {inventoryPurchaseUnit(product)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-2 shrink-0">
                            <span className={`text-lg font-bold ${product.stockQuantity === 0 ? 'text-red-500' : isLowStock(product) ? 'text-amber-600' : 'text-gray-900 dark:text-gray-100'}`}>
                              {product.stockQuantity}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`Decrease stock of ${product.name} by 1`}
                                disabled={adjustment.busy || !!adjustment.pending || actingKey === key}
                                onClick={() => applyStockUpdate({ productId: product.id }, { delta: -1 })}
                                className="min-h-11 min-w-11 p-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 disabled:opacity-50 flex items-center justify-center"
                              >
                                <Minus className="w-4 h-4 text-gray-600 dark:text-gray-400 dark:text-gray-500" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Increase stock of ${product.name} by 1`}
                                disabled={adjustment.busy || !!adjustment.pending || actingKey === key}
                                onClick={() => applyStockUpdate({ productId: product.id }, { delta: 1 })}
                                className="min-h-11 min-w-11 p-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 disabled:opacity-50 flex items-center justify-center"
                              >
                                <Plus className="w-4 h-4 text-gray-600 dark:text-gray-400 dark:text-gray-500" />
                              </button>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-3 pl-0 sm:pl-11">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Set stock of ${product.name} to an exact value`}
                            placeholder="Set to value…"
                            value={setValueInputs[key] ?? ''}
                            onChange={(e) => changeCountDraft(key,e.target.value,product.inventoryRevision)}
                            className="min-h-11 w-32 px-3 py-2 border border-gray-300 rounded-lg text-sm"
                          />
                          <button
                            type="button"
                            disabled={adjustment.busy || !!adjustment.pending || actingKey === key || (setValueInputs[key] ?? '').trim() === ''}
                            onClick={() => submitSetValue({ productId: product.id })}
                            className="min-h-11 px-4 bg-primary hover:bg-primary/90 text-white rounded-lg text-sm font-medium disabled:opacity-50"
                          >
                            Set
                          </button>
                          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:ml-1">
                            <input
                              type="text"
                              inputMode="decimal"
                              aria-label={`Low-stock alert threshold for ${product.name} (empty = platform default ${LOW_STOCK_FALLBACK})`}
                              placeholder={`Alert at… (default ${LOW_STOCK_FALLBACK})`}
                              value={thresholdInputs[key] ?? ''}
                              onChange={(e) => setThresholdInputs((prev) => ({ ...prev, [key]: e.target.value }))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') submitThreshold(product.id);
                              }}
                              className="min-h-11 w-40 px-3 py-2 border border-gray-300 rounded-lg text-sm"
                            />
                            <button
                              type="button"
                              disabled={adjustment.busy || !!adjustment.pending || actingKey === key || (thresholdInputs[key] ?? '').trim() === ''}
                              onClick={() => submitThreshold(product.id)}
                              className="min-h-11 px-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-gray-700 dark:text-gray-300 rounded-lg text-xs font-medium hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 disabled:opacity-50"
                            >
                              Alert
                            </button>
                            {product.stockAlertThreshold != null && (
                              <button
                                type="button"
                                aria-label={`Reset ${product.name} to the platform default alert line (${LOW_STOCK_FALLBACK})`}
                                disabled={adjustment.busy || !!adjustment.pending || actingKey === key}
                                onClick={() => submitThresholdValue(product.id, null)}
                                className="min-h-11 px-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-gray-500 dark:text-gray-400 dark:text-gray-500 rounded-lg text-xs font-medium hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 disabled:opacity-50"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                          {actingKey === key && <RefreshCw className="w-4 h-4 text-gray-400 dark:text-gray-500 dark:text-gray-400 animate-spin" aria-label="Saving" />}
                        </div>
                      </div>

                      {/* Variant rows (real nested variants) */}
                      {isExpanded && product.variants.length === 0 && (
                        <p className="px-4 pb-4 pl-14 text-xs text-gray-400 dark:text-gray-500 dark:text-gray-400">This product has no variants.</p>
                      )}
                      {isExpanded &&
                        product.variants.map((variant) => {
                          const vKey = `v:${variant.id}`;
                          return (
                            <div key={variant.id} className="px-4 pb-4 pl-11 sm:pl-14">
                              <div className="bg-gray-50 dark:bg-gray-950 rounded-lg p-3">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-gray-800 dark:text-gray-200">
                                      {variant.variantName}: {variant.variantValue}
                                    </p>
                                    <p className="text-[11px] text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-0.5">
                                      {variant.sku ? `SKU ${variant.sku} · ` : ''}
                                      {variant.priceOverride != null ? `Price override ${variant.priceOverride} BDT` : 'Base price applies'}
                                    </p>
                                    <div className="mt-1.5">
                                      <StockChip quantity={variant.stockQuantity} unit={inventoryPurchaseUnit(product)} alertLine={alertLineFor(product)} />
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      aria-label={`Decrease stock of ${variant.variantValue} by 1`}
                                      disabled={adjustment.busy || !!adjustment.pending || actingKey === vKey}
                                      onClick={() => applyStockUpdate({ variantId: variant.id }, { delta: -1 })}
                                      className="min-h-11 min-w-11 p-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 disabled:opacity-50 flex items-center justify-center"
                                    >
                                      <Minus className="w-4 h-4 text-gray-600 dark:text-gray-400 dark:text-gray-500" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Increase stock of ${variant.variantValue} by 1`}
                                      disabled={adjustment.busy || !!adjustment.pending || actingKey === vKey}
                                      onClick={() => applyStockUpdate({ variantId: variant.id }, { delta: 1 })}
                                      className="min-h-11 min-w-11 p-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-lg hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 disabled:opacity-50 flex items-center justify-center"
                                    >
                                      <Plus className="w-4 h-4 text-gray-600 dark:text-gray-400 dark:text-gray-500" />
                                    </button>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 mt-3">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Set stock of ${variant.variantValue} to an exact value`}
                                    placeholder="Set to value…"
                                    value={setValueInputs[vKey] ?? ''}
                                    onChange={(e) => changeCountDraft(vKey,e.target.value,product.inventoryRevision)}
                                    className="min-h-11 w-32 px-3 py-2 border border-gray-300 rounded-lg text-sm"
                                  />
                                  <button
                                    type="button"
                                    disabled={adjustment.busy || !!adjustment.pending || actingKey === vKey || (setValueInputs[vKey] ?? '').trim() === ''}
                                    onClick={() => submitSetValue({ variantId: variant.id })}
                                    className="min-h-11 px-4 bg-primary hover:bg-primary/90 text-white rounded-lg text-sm font-medium disabled:opacity-50"
                                  >
                                    Set
                                  </button>
                                  {actingKey === vKey && <RefreshCw className="w-4 h-4 text-gray-400 dark:text-gray-500 dark:text-gray-400 animate-spin" aria-label="Saving" />}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mt-6">
          <button onClick={() => navigate('inventory-restock')} className="min-h-11 py-3 px-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 text-center hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800">
            Restock planning
          </button>
          <button onClick={() => navigate('inventory-audit-log')} className="min-h-11 py-3 px-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 text-center hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800">
            Stock audit info
          </button>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400 mt-4">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Every quick edit above is verified against your own catalog server-side and written in one transaction. "Alert" sets this product's own low-stock line — variants inherit it, and the product page shows urgency once stock dips to it.
        </p>
      </div>
    </motion.div>
  );
}

export default InventoryManagementPage;
