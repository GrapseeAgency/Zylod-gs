'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuthStore } from '@/store/auth-store'
import { useDevicePrefs } from '@/hooks/use-device-prefs'
import { bnMessages } from './web-locale-bn'
import { bnRoleMessages } from './web-role-locale-bn'
import { bnJourneyMessages } from './web-journey-locale-bn'
import {bnProcurementFollowupMessages} from './web-procurement-followup-bn'
import {bnPurchaseMessages} from './web-purchase-bn'
import {bnRfqHistoryMessages} from './web-rfq-history-bn'
import {bnServiceMessages} from './web-service-bn'
import {bnInquiryMessages} from './web-inquiry-bn'
import {bnReturnMessages} from './web-return-bn'
import {bnBuyerHistoryMessages} from './web-buyer-history-bn'
import {bnDeliveryMessages} from './web-delivery-bn'
import {bnReviewMessages} from './web-review-bn'
import {bnSupportMessages} from './web-support-bn'
import {bnComplaintMessages} from './web-complaint-bn'
import {bnPriceSearchMessages} from './web-price-search-bn'
import {bnWatchMessages} from './web-watch-bn'
import {bnDirectoryMessages} from './web-directory-bn'
import {bnProductWatchMessages} from './web-price-watch-bn'
import {bnPromoNoticeMessages} from './web-promo-notice-bn'
import {bnOrderNoticeMessages} from './web-order-notice-bn'
import {bnSupplierCatalogMessages} from './web-supplier-catalog-bn'
const webMessages={...bnSupplierCatalogMessages,...bnOrderNoticeMessages,...bnPromoNoticeMessages,...bnProductWatchMessages,...bnDirectoryMessages,...bnWatchMessages,...bnPriceSearchMessages,...bnMessages,...bnRoleMessages,...bnJourneyMessages,...bnProcurementFollowupMessages,...bnPurchaseMessages,...bnRfqHistoryMessages,...bnServiceMessages,...bnInquiryMessages,...bnReturnMessages,...bnBuyerHistoryMessages,...bnDeliveryMessages,...bnReviewMessages,...bnSupportMessages,...bnComplaintMessages}

export type WebLanguage = 'en' | 'bn'
export const LOCALIZED_SHOPPING_PAGES = new Set(['wholesale-terms','buyer-terms','seller-terms','wholesale-agreement','home','wishlist', 'search-results', 'category-browser', 'category-products', 'product-detail', 'cart', 'checkout', 'language-settings', 'app-language-settings', 'profile','buyer-profile','seller-profile','supplier-profile','buyer-dashboard','seller-dashboard','supplier-dashboard','account-settings','buyer-settings','edit-profile','tax-information','delete-account','account-suspended','orders','buyer-orders','rfq-list','quote-request','customer-rfq-inbox','return-request','buyer-returns','return-management','returns-exchange','warranty-claims','return-page','return-claim-detail','help-center','help','support','admin-dashboard','admin-profile','seller-orders','supplier-orders','seller-order-management','reorder','quick-order','bulk-pricing','price-list','pricing','wholesale-pricing','notifications','notification-detail','my-samples','supplier-samples','admin-inspections','order-detail','buyer-queries','customer-queries','customer-query-detail','seller-storefront','return-detail','admin-returns','submit-ticket','report-user','reschedule-delivery','missed-delivery','order-feedback','delivery-confirmation','write-review','upload-review-photos','product-reviews','seller-reviews','seller-review-reply','seller-create-ticket','support-tickets','seller-support','ticket-detail','seller-ticket-detail','admin-support-tickets','seller-order-detail','search-price-alert','price-alerts','back-in-stock-alerts','stock-alert-create','warehouse-locator','price-drop-alerts','price-alert-create','promo-notifications','promo-detail','newsletter','notification-filter','order-updates','order-update-detail','delivery-proof','escrow-protection-guide','payment-methods-detail'])
LOCALIZED_SHOPPING_PAGES.add('favorite-suppliers')
for (const page of ['add-card','credit-debit-cards','bank-accounts','add-bank-account','seller-payout-methods','upi-payment-setup']) LOCALIZED_SHOPPING_PAGES.add(page)
LOCALIZED_SHOPPING_PAGES.add('product-qa')
LOCALIZED_SHOPPING_PAGES.add('seller-tax-invoices')
LOCALIZED_SHOPPING_PAGES.add('seller-bulk-order-inquiry')
LOCALIZED_SHOPPING_PAGES.add('return-policy')
LOCALIZED_SHOPPING_PAGES.add('refund-policy')
for (const page of ['buyer-protection-policy','buyer-protection','quality-guarantee','quality-check','trade-assurance','compliance-center']) LOCALIZED_SHOPPING_PAGES.add(page)
for (const page of ['supplier-products','supplier-listing','suppliers','supplier-directory','approved-suppliers','business-directory','featured-suppliers','manufacturing-partners','top-suppliers','verified-suppliers']) LOCALIZED_SHOPPING_PAGES.add(page)
for (const page of ['transaction-history','transaction-detail']) LOCALIZED_SHOPPING_PAGES.add(page)
for (const page of ['profile-photo','crop-image','business-profile','account-verification-badge']) LOCALIZED_SHOPPING_PAGES.add(page)
LOCALIZED_SHOPPING_PAGES.add('payment-history')
LOCALIZED_SHOPPING_PAGES.add('delivery-chat')
for(const page of ['notification-preferences','notification-preferences-page','email-preferences','push-notification-settings','push-notification-per-channel','notification-sound-settings','notification-quiet-hours','notification-muted','order-status-subscriptions','promo-preferences','delivery-tracking-alerts'])LOCALIZED_SHOPPING_PAGES.add(page)
for (const page of ['import-export-tracker','freight-tracking','customs-clearance','international-shipping']) LOCALIZED_SHOPPING_PAGES.add(page)
for (const page of ['pickup-point','pickup-points','shipping-policies','shipping-policy','shipping-policy-detail','delivery-policy','logistics-delivery-policy','shipping-faq']) LOCALIZED_SHOPPING_PAGES.add(page)
function languageOf(value: unknown): WebLanguage { return value === 'bn' ? 'bn' : 'en' }

type LocaleContextValue = {
  language: WebLanguage
  account: boolean
  configured: boolean
  loading: boolean
  saving: boolean
  error: string
  setLanguage: (language: WebLanguage) => Promise<void>
  t: (english: string) => string
}
const LocaleContext = createContext<LocaleContextValue>({ language: 'en', account: false, configured: false, loading: false, saving: false, error: '', setLanguage: async () => {}, t: (s) => s })

/** Explicit account choice outranks the browser's pre-existing guest preference.
 * A missing account record is not an explicit Bengali choice: keep the web's
 * existing English/device default. Do not change the shared native API default.
 * Confirm server writes before applying; discard late reads after a write or
 * account change so a newly authenticated user cannot inherit another's choice. */
export function WebLocaleProvider({ children }: { children: ReactNode }) {
  const accountId = useAuthStore(s => s.isAuthenticated ? s.user?.id : undefined)
  const { prefs, update } = useDevicePrefs()
  const [saved, setSaved] = useState<{ owner: string; language: WebLanguage; configured: boolean } | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const operation = useRef(0)
  const currentOwner = useRef(accountId)
  currentOwner.current = accountId

  useEffect(() => {
    const seq = ++operation.current
    setSaved(null)
    setError('')
    setSaving(false)
    if (!accountId) { setLoading(false); return }
    const controller = new AbortController()
    setLoading(true)
    fetch('/api/profile/language', { credentials: 'include', signal: controller.signal })
      .then(async response => {
        const json = await response.json().catch(() => null)
        if (seq !== operation.current || controller.signal.aborted) return
        if (!response.ok || !json?.success) throw new Error('Could not load your saved language. Try choosing it again.')
        setSaved({ owner: accountId, language: languageOf(json.data?.language), configured: Boolean(json.data?.configured) })
      })
      .catch(e => { if (!controller.signal.aborted && seq === operation.current) setError(e instanceof Error ? e.message : 'Could not load language preference.') })
      .finally(() => { if (!controller.signal.aborted && seq === operation.current) setLoading(false) })
    return () => controller.abort()
  }, [accountId])

  const configured = !!accountId && saved?.owner === accountId && saved.configured
  const language = configured ? saved!.language : languageOf(prefs.language)
  useEffect(() => { document.documentElement.lang = language }, [language])

  const setLanguage = useCallback(async (next: WebLanguage) => {
    if (saving) return
    setError('')
    if (!accountId) {
      if (!update('language', next)) setError('Could not save your language on this browser. Check browser storage settings.')
      return
    }
    const seq = ++operation.current
    setLoading(false)
    setSaving(true)
    try {
      const response = await fetch('/api/profile/language', { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: next }) })
      const json = await response.json().catch(() => null)
      if (seq !== operation.current || currentOwner.current !== accountId) return
      if (!response.ok || !json?.success || json.data?.language !== next) throw new Error(response.status === 401 ? 'Your session ended. Sign in again to save your language.' : 'Could not save your language. Please try again.')
      setSaved({ owner: accountId, language: next, configured: true })
    } catch (e) {
      if (seq === operation.current && currentOwner.current === accountId) setError(e instanceof Error ? e.message : 'Could not save your language.')
    } finally {
      if (seq === operation.current && currentOwner.current === accountId) setSaving(false)
    }
  }, [accountId, saving, update])

  const value = useMemo(() => ({ language, account: !!accountId, configured, loading, saving, error, setLanguage, t: (english: string) => language === 'bn' && Object.prototype.hasOwnProperty.call(webMessages, english) ? webMessages[english] : english }), [language, accountId, configured, loading, saving, error, setLanguage])
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}
export const useWebLocale = () => useContext(LocaleContext)

/** Until the rest of the site and provider/seller content are translated, keep
 * the scope visible (and let assistive technology pronounce English pages). */
export function LocalePageContent({ page, children }: { page: string; children: ReactNode }) {
  const { language } = useWebLocale()
  const core = LOCALIZED_SHOPPING_PAGES.has(page)
  return <>
    {language === 'bn' && <div lang="bn" className="px-3 py-1.5 text-xs leading-relaxed bg-muted/50 text-muted-foreground border-b border-border" data-zylod-locale-scope>
      {core ? 'বাংলা (আংশিক) · পণ্যের তথ্য, কিছু ফর্ম ও সেবার তথ্য মূল ভাষায় থাকতে পারে।' : 'এই পৃষ্ঠার বাংলা অনুবাদ এখনো সম্পূর্ণ হয়নি। নিচের বিষয়বস্তু ইংরেজিতে দেখানো হচ্ছে।'}
    </div>}
    {/* Keep the page mounted when the preference resolves or changes. */}
    <div lang={language === 'bn' && !core ? 'en' : language} className="contents">{children}</div>
  </>
}
