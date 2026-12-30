'use client'
import { unsupportedPurchaseCurrency } from '@/lib/purchase-currency'

import {CartToShelfControl} from '@/components/saved/cart-to-shelf-control'
import { useWebLocale } from '@/lib/web-locale'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { purchaseDraftIssue,formatPurchaseDisplay,stepPurchaseQuantity } from '@/lib/purchase-display'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {isUsableReviewedPurchaseBasis,reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'
import React, { useState, useMemo, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import { useCartStore, CartItemData } from '@/store/cart-store'
import { useAuthStore } from '@/store/auth-store'
import { toast } from 'sonner'
import {
  ArrowLeft, Minus, Plus, Lock, ShoppingBag,
  Trash2, CheckCircle2, Circle, Zap
} from 'lucide-react'

/* ══════════════════════════════════════════════════════════════
   CART PAGE
   • Select / deselect items (checkbox per card + select all)
   • Cancel (remove) any item from the cart
   • Edit quantity per item (MOQ-aware stepper + direct input)
   • Buy ONE item only — skips the rest
   • Accurate order summary computed from SELECTED items using
     tier-priced totals (item.totalPrice), not naive qty × unit
   ══════════════════════════════════════════════════════════════ */
export function CartPage() {
  const { language, t } = useWebLocale()
  const { navigate, goBack } = useNavigationStore()
  const { items, removeItem, updateQuantity, syncing, isSynced, syncError } = useCartStore()
  const { getCurrencyInfo } = useCurrencyStore()
  const currency = getCurrencyInfo()
  const formatPrice = (n:number) => formatPurchaseDisplay(n,currency)

  /* ─── Server-cart hydration on mount ───
     The cart STORE is client-local (persisted per device); the SERVER cart is
     the cross-session truth. A returning buyer (new device / fresh session)
     starts with an empty local store while the server still holds their
     lines — without this pull the cart page lied 'Your cart is empty' and
     the write-side sync (syncWithApiBackground) had no read-side twin.
     syncWithApi MERGES (local first, API-only rows added, fields healed). */
  useEffect(() => {
    const user = useAuthStore.getState().user
    if (user?.id) void useCartStore.getState().syncWithApi(user.id)
  }, [])

  /* ─── t195 GUEST WALL (hooks-safe: declared AFTER every hook below) ───
     The cart is account-scoped (server sync, MOQ enforcement, checkout).
     A guest who somehow reaches this page with local rows (stale storage,
     deep link) sees the sign-in state FIRST — never a working cart with
     checkout buttons, and the boot session-reconciliation already cleared
     any ghost auth state that would have said otherwise. */
  const isAuthed = useAuthStore((s) => s.isAuthenticated)

  /* ─── Selection state: everything selected by default ─── */
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null)
  const [savingIds,setSavingIds]=useState<Record<string,boolean>>({})
  const [savedNotice,setSavedNotice]=useState(false)
  const [drafts,setDrafts]=useState<Record<string,string>>({})

  const isSelected = (id: string) =>
    selectedIds === null || selectedIds.has(id)

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev === null ? items.map((i) => i.id) : prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected = items.length > 0 && items.every((i) => isSelected(i.id))

  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : null)
  }

  /* ─── Selected items drive the summary ───
     No manual useMemo: the React Compiler memoizes this automatically, and
     isSelected's closure (selectedIds + items) is exactly the dependency set. */
  const selectedItems = items.filter((i) => isSelected(i.id))

  /* Tier-accurate line totals come straight from the store */
  const subtotal = useMemo(
    () => selectedItems.reduce((acc, i) => acc + i.totalPrice, 0),
    [selectedItems]
  )
  const clearDraft=(id:string)=>setDrafts(prev=>{const next={...prev};delete next[id];return next})
  const hasUnreviewed=(item:CartItemData)=>drafts[item.id]!==undefined&&exactPurchaseQuantity(drafts[item.id])!==item.quantity
  const basisUnavailable=(item:CartItemData)=>!isUsableReviewedPurchaseBasis({unit:item.unit,bundleSize:item.bundleSize})
  const blockedLine=(item:CartItemData)=>!!savingIds[item.id]||basisUnavailable(item)||!!item.pricingIssue||hasUnreviewed(item)
  const selectedBlocked=selectedItems.some(blockedLine)
  const inputName=(item:CartItemData)=>[item.productName,item.variantName,item.variantValue].filter(Boolean).join(' · ')
  const handleQtyChange = async (item: CartItemData, delta: number) => {
    const stepSize = item.unit === 'kg' ? 0.5 : Math.max(1, Math.round(item.moq / 5))
    const newQty = stepPurchaseQuantity(item.quantity,delta<0?-stepSize:stepSize)
    if(basisUnavailable(item)||purchaseDraftIssue(newQty,item.moq,item.maxOrderQty)||useCartStore.getState().syncing)return
    if(await updateQuantity(item.id,newQty))clearDraft(item.id)
  }

  const handleQtyInput = async (item: CartItemData, value: string) => {
    const parsed=exactPurchaseQuantity(value)
    if(basisUnavailable(item)||purchaseDraftIssue(value,item.moq,item.maxOrderQty)||parsed===null)return
    if(parsed===item.quantity){clearDraft(item.id);return}
    if(useCartStore.getState().syncing)return
    if(await updateQuantity(item.id,parsed))clearDraft(item.id)
  }

  const handleRemove = async (item: CartItemData) => {
    if (await removeItem(item.id)) toast.success('Removed from cart', { description: item.productName })
  }
  const beginCheckout = (lines: CartItemData[]) => {
    if (!isSynced || useCartStore.getState().syncing || !lines.length || lines.some(blockedLine)) return
    navigate('checkout', { cartItems: lines.map(i => i.id).join(','), attempt: crypto.randomUUID() })
  }

  /* Buy a single product — bypasses everything else in the cart */
  const buyThisOnly = (item: CartItemData) => beginCheckout([item])

  // Show the ordered count and the exact recorded purchasing unit/pack.
  // Do not infer the contents of a bundle or round a historical pack size.
  const lineUnit=(item:CartItemData)=>t(reviewedPurchaseUnitLabel({unit:item.unit,bundleSize:item.bundleSize}))
  const lineQtyLabel=(item:CartItemData)=>String(item.quantity)+' '+lineUnit(item)

  /* ─── t195 GUEST WALL — after every hook, before any render branch ─── */
  if (!isAuthed) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <header className="sticky top-0 z-30 bg-card border-b border-border px-4 py-3 flex items-center gap-3 md:hidden">
          <button onClick={goBack} className="h-11 w-11 grid place-items-center text-muted-foreground hover:text-foreground" title={t("Back")} aria-label={t("Back")}>
            <ArrowLeft className="h-6 w-6" />
          </button>
          <span className="text-lg font-black tracking-tight text-primary">{t("Your Cart")}</span>
        </header>
        <div className="max-w-lg mx-auto px-4 py-16 md:py-24 text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
            <ShoppingBag className="h-9 w-9 text-muted-foreground" />
          </div>
          <h1 className="text-base font-black">{t("Sign in to use your cart")}</h1>
          <p className="text-xs text-muted-foreground mt-1 mb-6 max-w-xs mx-auto">
            {t("Your cart, addresses and checkout live in your Zylod account — sign in or create one to continue.")}
          </p>
          <div className="flex flex-col gap-2 max-w-xs mx-auto">
            <Button
              onClick={() => navigate('login')}
              className="w-full h-12 rounded-2xl bg-primary hover:bg-primary/90 text-white font-bold text-sm"
            >
              {t("Sign In")}
            </Button>
            <Button
              onClick={() => navigate('register-buyer')}
              variant="outline"
              className="w-full h-11 rounded-2xl font-bold text-sm"
            >
              {t("Create Account")}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  if (!isSynced) {
    return <div className="mx-auto max-w-lg p-8 text-center space-y-4" aria-live="polite">
      <h1 className="text-lg font-bold">{t("Your cart")}</h1>
      <p>{syncing ? 'Loading your latest cart…' : syncError || 'Your cart needs to be refreshed.'}</p>
      {!syncing && <Button onClick={() => { const id = useAuthStore.getState().user?.id; if (id) void useCartStore.getState().syncWithApi(id) }}>{t("Refresh cart")}</Button>}
    </div>
  }

  const openSaved=<Button type="button" variant="outline" onClick={()=>navigate('save-for-later')}>{language==='bn'?'সংরক্ষিত পণ্য দেখুন':'Open saved items'}</Button>
  const savedFeedback=savedNotice?<p role="status" className="text-sm">{language==='bn'?'নির্বাচিত কার্ট লাইনটি সংরক্ষিত হয়েছে।':'The selected cart line was saved.'}</p>:null

  /* ─── Empty state ─── */
  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <header className="sticky top-0 z-30 bg-card border-b border-border px-4 py-3 flex items-center gap-3 md:hidden">
          <button onClick={goBack} className="h-11 w-11 grid place-items-center text-muted-foreground hover:text-foreground" title={t("Back")} aria-label={t("Back")}>
            <ArrowLeft className="h-6 w-6" />
          </button>
          <span className="text-lg font-black tracking-tight text-primary">{t("Your Cart")}</span>
        </header>
        <div className="max-w-lg mx-auto px-4 py-16 md:py-24 text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
            <ShoppingBag className="h-9 w-9 text-muted-foreground" />
          </div>
          <h1 className="text-base font-black">{t("Your cart is empty")}</h1>
          <p className="text-xs text-muted-foreground mt-1 mb-6">{t("Browse wholesale deals and add products to get started.")}</p>
          <Button
            onClick={() => navigate('home')}
            className="w-full max-w-xs h-12 rounded-2xl bg-primary hover:bg-primary/90 text-white font-bold text-sm"
          >
            {t("Start Shopping")}
          </Button>
          <div className="mt-3 space-y-2">{savedFeedback}{openSaved}</div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background pb-48 lg:pb-10 text-foreground">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-card border-b border-border px-4 py-3 md:hidden">
        <div className="flex items-center justify-between max-w-lg mx-auto">
          <button onClick={goBack} className="h-11 w-11 grid place-items-center text-muted-foreground hover:text-foreground" title={t("Back")} aria-label={t("Back")}>
            <ArrowLeft className="h-6 w-6" />
          </button>
          <span className="text-lg font-black tracking-tight text-primary">{t("Your Cart")}</span>
          {/* Select all */}
          <button
            onClick={toggleAll}
            role="checkbox" aria-checked={allSelected?true:selectedItems.length?"mixed":false} aria-label={t("Select all for checkout")}
            className="min-h-11 px-2 flex items-center gap-1.5 text-[11px] font-bold text-primary active:scale-95 transition-transform"
          >
            {allSelected ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
            {t('All')}
          </button>
        </div>
      </header>

      <div className="px-4 py-4 md:px-6 md:py-6 space-y-3 max-w-lg mx-auto lg:max-w-5xl lg:grid lg:grid-cols-3 lg:gap-6 lg:space-y-0 lg:items-start">
        <div className="space-y-3 lg:col-span-2">
        <h1 className="text-lg font-bold">{t("Your Cart")}</h1>
        {savedFeedback}{openSaved}
        {/* Title row */}
        <div className="flex items-baseline justify-between">
          <p className="text-xs md:text-sm text-muted-foreground">
            {items.length}{" "}{t("product")}{language === 'en' && items.length !== 1 ? 's' : ''} · {selectedItems.length}{" "}{t("selected")}
          </p>
          {selectedIds !== null && selectedItems.length < items.length && (
            <button
              onClick={() => setSelectedIds(null)}
              className="text-[11px] font-semibold text-primary"
            >
              {t("Select all for checkout")}
            </button>
          )}
        </div>

        {/* ─── Cart Items ─── */}
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {items.map((item) => {
              const checked = isSelected(item.id)
              const draft=drafts[item.id]??String(item.quantity)
              const invalidBasis=basisUnavailable(item)
              const issue=invalidBasis?'Recorded purchase basis is unavailable. Ask the supplier to clarify the unit or pack before purchasing.':purchaseDraftIssue(draft,item.moq,item.maxOrderQty)
              const unresolved=hasUnreviewed(item)
              const stepSize=item.unit==="kg"?0.5:Math.max(1,Math.round(item.moq/5))
              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -60, height: 0, marginBottom: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`bg-card rounded-2xl border overflow-hidden transition-colors ${
                    checked ? 'border-primary/40' : 'border-border opacity-70'
                  }`}
                >
                  <div className="flex">
                    {/* Select checkbox strip */}
                    <button
                      onClick={() => toggleItem(item.id)}
                      className={`w-11 shrink-0 flex items-start justify-center pt-4 transition-colors ${
                        checked ? 'text-primary' : 'text-muted-foreground'
                      }`}
                      role="checkbox" aria-checked={checked} aria-label={t("Select item")+": "+inputName(item)}
                    >
                      {checked ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
                    </button>

                    <div className="flex-1 py-4 pr-4 space-y-3 min-w-0">
                      {/* Product row */}
                      <div className="flex gap-3">
                        <button
                          onClick={() => navigate('product-detail', { productId: item.productId, ...(item.variantId ? {variantId:item.variantId}:{}) })}
                          aria-label={item.productName}
                          className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden bg-muted shrink-0"
                        >
                          {item.productImage ? (
                            <img src={item.productImage} alt={item.productName} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <ShoppingBag className="h-7 w-7 text-muted-foreground/50" />
                            </div>
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <h2 className="text-sm font-bold leading-snug break-words">{item.productName}</h2>
                          <p className="text-xs text-muted-foreground mt-0.5 break-words">
                            {item.supplierName}{" "}{t("· MOQ")}{" "}{item.moq} {lineUnit(item)}
                          </p>
                          {item.variantId&&<p className="text-xs text-muted-foreground break-words">{[item.variantName,item.variantValue].filter(Boolean).join(": ")}</p>}
                          <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                            <span className="text-sm font-black text-primary">{invalidBasis||item.pricingIssue?"—":formatPrice(item.unitPrice)}</span>
                            <span className="text-[10px] text-muted-foreground">/ {lineUnit(item)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Controls: qty stepper · line total · actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {/* Stepper */}
                        <div className="flex items-center border border-border rounded-xl bg-background p-1">
                          <button
                            disabled={savingIds[item.id] || invalidBasis || syncing || unresolved || !!purchaseDraftIssue(stepPurchaseQuantity(item.quantity,-stepSize),item.moq,item.maxOrderQty)}
                            onClick={() => handleQtyChange(item, -1)}
                            className="w-11 h-11 rounded-lg bg-card flex items-center justify-center text-muted-foreground hover:text-foreground active:scale-95 transition-transform"
                            aria-label={t("Decrease quantity")+": "+inputName(item)}
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            value={draft}
                            disabled={savingIds[item.id]||invalidBasis||syncing}
                            onChange={e=>setDrafts(prev=>({...prev,[item.id]:e.target.value}))}
                            onBlur={e=>void handleQtyInput(item,e.target.value)}
                            onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur()}}}
                            inputMode="decimal"
                            className="w-16 min-h-11 text-center text-sm font-bold tabular-nums bg-transparent focus-visible:ring-2 focus-visible:ring-primary"
                            aria-label={t("Quantity")+": "+inputName(item)}
                            aria-invalid={!!issue}
                            aria-describedby={issue?"cart-qty-"+item.id:undefined}
                          />
                          <button
                            disabled={savingIds[item.id] || invalidBasis || syncing || unresolved || !!purchaseDraftIssue(stepPurchaseQuantity(item.quantity,stepSize),item.moq,item.maxOrderQty)}
                            onClick={() => handleQtyChange(item, 1)}
                            className="w-11 h-11 rounded-lg bg-card flex items-center justify-center text-muted-foreground hover:text-foreground active:scale-95 transition-transform"
                            aria-label={t("Increase quantity")+": "+inputName(item)}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>

                        {/* Line total — tier priced */}
                        <div className="text-right">
                          <div className="text-sm font-black">{invalidBasis||item.pricingIssue?"—":formatPrice(item.totalPrice)}</div>
                          <div className="text-[10px] text-muted-foreground">{lineQtyLabel(item)}</div>
                        </div>
                      </div>

                      {issue&&<p id={"cart-qty-"+item.id} role="alert" className="text-xs text-destructive">{t(issue)}</p>}
                      {unresolved&&<button type="button" className="min-h-11 text-xs underline text-primary" onClick={()=>clearDraft(item.id)}>{t("Use recorded cart quantity")}</button>}
                      {item.pricingIssue && !(invalidBasis && item.pricingIssueCode==='UNSUPPORTED_PURCHASE_BASIS') && <p role="alert" className="text-xs text-destructive">{item.pricingIssueCode==='UNSUPPORTED_CURRENCY' ? unsupportedPurchaseCurrency(item.listingCurrency,language) ?? item.pricingIssue : item.pricingIssue}</p>}

                      <CartToShelfControl key={item.id+':'+(useAuthStore.getState().user?.id??'')} item={item} disabled={syncing||unresolved} locked={!!savingIds[item.id]}
                        onLock={v=>setSavingIds(old=>({...old,[item.id]:v}))} onSaved={()=>setSavedNotice(true)} />
                      {/* Actions: remove + buy this only */}
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          disabled={savingIds[item.id]||syncing}
                          onClick={() => handleRemove(item)}
                          className="flex items-center gap-1 min-h-11 px-3 rounded-lg border border-destructive/30 text-destructive text-[11px] font-bold hover:bg-destructive/10 transition-colors active:scale-95"
                        >
                          <Trash2 className="h-3 w-3" />
                          {t("Remove")}
                        </button>
                        <button
                          onClick={() => buyThisOnly(item)}
                          disabled={syncing||blockedLine(item)}
                          className="flex-1 flex items-center justify-center gap-1 min-h-11 rounded-lg border border-primary/40 text-primary text-[11px] font-bold hover:bg-primary/5 transition-colors active:scale-95"
                        >
                          <Zap className="h-3 w-3" />
                          {t("Buy This Only")}
                        </button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )
            })}
          </AnimatePresence>
        </div>
        </div>

        {/* ─── Desktop Order Summary (selected items only) ─── */}
        <aside className="hidden lg:block lg:sticky lg:top-24 lg:self-start">
          <div className="bg-card rounded-2xl border border-border p-5 space-y-3">
            <h2 className="text-sm font-bold">{t("Order Summary")}</h2>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>{t("Goods subtotal")} · {selectedItems.length} {t("selected")}</span>
                <span className="font-semibold text-foreground">{selectedBlocked?"—":formatPrice(subtotal)}</span>
              </div>
              {items.length !== selectedItems.length && (
                <div className="flex justify-between text-[10px] text-muted-foreground">
                  <span>{items.length - selectedItems.length}{" "}{t("unselected item(s) stay in your cart")}</span>
                  <span />
                </div>
              )}
              <div className="flex justify-between text-muted-foreground">
                <span>{t("Shipping")}</span>
                <span>{t("Quote or separate agreement")}</span>
              </div>
            </div>
            {selectedBlocked&&<p role="status" className="text-xs text-destructive">{t("Resolve selected cart lines before checkout.")}</p>}
            {currency.code!=="BDT"&&!selectedBlocked&&<p className="text-xs text-muted-foreground">{t("Actual goods amount (BDT)")}: {formatSettlementBdt(subtotal)}</p>}
            <div className="pt-2 border-t border-border flex items-center gap-3">
              <div className="min-w-0">
                <div className="text-[10px] text-muted-foreground font-medium">{t("Total")}</div>
                <div className="text-lg font-black text-primary leading-none">{selectedBlocked?"—":formatPrice(subtotal)}</div>
              </div>
              <Button
                onClick={() => beginCheckout(selectedItems)}
                disabled={selectedItems.length === 0 || syncing || !isSynced || selectedBlocked}
                className="flex-1 bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs flex items-center justify-center gap-2"
              >
                <Lock className="h-4 w-4" />
                {t("Proceed to Checkout (")}{selectedItems.length})
              </Button>
            </div>
          </div>
        </aside>
      </div>

      {/* ─── Sticky Order Summary (selected items only) ─── */}
      <motion.div
        layout
        className="fixed bottom-[var(--bottom-nav-h)] left-0 right-0 z-40 border-t border-border bg-card/95 backdrop-blur-md shadow-[0_-4px_20px_rgba(0,0,0,0.08)] lg:hidden"
      >
        <div className="max-w-lg mx-auto px-4 py-3 space-y-2.5">
          {/* Summary lines */}
          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-muted-foreground">
              <span>{t("Goods subtotal")} · {selectedItems.length} {t("selected")}</span>
              <span className="font-semibold text-foreground">{selectedBlocked?"—":formatPrice(subtotal)}</span>
            </div>
            {items.length !== selectedItems.length && (
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>{items.length - selectedItems.length}{" "}{t("unselected item(s) stay in your cart")}</span>
                <span />
              </div>
            )}
            <div className="flex justify-between text-muted-foreground">
              <span>{t("Shipping")}</span>
              <span>{t("Quote or separate agreement")}</span>
            </div>
          </div>

          {selectedBlocked&&<p className="text-xs text-destructive">{t("Resolve selected cart lines before checkout.")}</p>}
          {currency.code!=="BDT"&&!selectedBlocked&&<p className="text-xs text-muted-foreground">{t("Actual goods amount (BDT)")}: {formatSettlementBdt(subtotal)}</p>}
          {/* Total + CTA */}
          <div className="flex items-center gap-3 pt-1">
            <div className="min-w-0">
              <div className="text-[10px] text-muted-foreground font-medium">{t("Total")}</div>
              <div className="text-lg font-black text-primary leading-none">{selectedBlocked?"—":formatPrice(subtotal)}</div>
            </div>
            <Button
              onClick={() => beginCheckout(selectedItems)}
              disabled={selectedItems.length === 0 || syncing || !isSynced || selectedBlocked}
              className="flex-1 bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs flex items-center justify-center gap-2 shadow-md"
            >
              <Lock className="h-4 w-4" />
              {t("Proceed to Checkout (")}{selectedItems.length})
            </Button>
          </div>
        </div>
      </motion.div>
    </div>
  )
}

export default CartPage
