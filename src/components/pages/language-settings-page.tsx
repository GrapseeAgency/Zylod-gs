'use client'

import React from 'react'
import {ReviewedAppearance} from '@/components/account/reviewed-appearance'
import { useWebLocale } from '@/lib/web-locale'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import {
  ArrowLeft, Globe, Check, Loader2, DollarSign, AlertCircle
} from 'lucide-react'
import type { CurrencyCode } from '@/store/currency-store'
import { PageLoader } from '@/components/ui/page-loader'

type LanguageId = 'bn' | 'en'

/**
 * Shared web language selection. Signed-in choices persist via account API;
 * guests use the existing browser-local preference.
 *
 * Bangla is a clearly disclosed partial shopping-interface preview.
 * Currency remains a separate device-local choice.
 */
export function LanguageSettingsPage() {
  const { language: selectedLang, account, configured, loading, saving, error: saveError, setLanguage: selectLanguage, t } = useWebLocale()
  const { goBack } = useNavigationStore()
  const { currentCurrency, setCurrency } = useCurrencyStore()

  const languages: { id: LanguageId; name: string; nativeName: string; region: string }[] = [
    { id: 'bn', name: 'Bengali', nativeName: 'বাংলা', region: 'বাংলাদেশ (National)' },
    { id: 'en', name: 'English (US)', nativeName: 'English', region: 'Global B2B Standard' },
  ]

  const currencies = [
    { code: 'BDT', symbol: '৳', label: 'Bangladeshi Taka (BDT)' },
    { code: 'USD', symbol: '$', label: 'United States Dollar (USD)' },
    { code: 'EUR', symbol: '€', label: 'Euro (EUR)' },
    { code: 'GBP', symbol: '£', label: 'British Pound (GBP)' },
    { code: 'AED', symbol: 'د.إ', label: 'UAE Dirham (AED)' },
  ]


  return (
    <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100 pb-24 md:pb-8">
      {/* Top Header */}
      <header className="md:hidden sticky top-0 z-30 bg-white dark:bg-gray-900/95 backdrop-blur-md border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs flex items-center justify-between">
        <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title={t('Back')}>
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className="text-base font-black tracking-tight text-primary">{t('Language & Locale')}</span>
        <div className="w-8" />
      </header>

      <main className="max-w-lg mx-auto lg:max-w-3xl px-4 py-5 md:px-6 md:py-6 space-y-4 md:space-y-6">
        {/* Banner */}
        <div className="bg-gradient-to-br from-slate-100 to-rose-100 dark:from-neutral-900 dark:to-rose-950 rounded-3xl p-5 md:p-6 text-gray-900 dark:text-white shadow-xl space-y-2">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 md:w-12 md:h-12 rounded-2xl bg-black/5 dark:bg-gray-900/10 border border-black/10 dark:border-white/20 flex items-center justify-center">
              <Globe className="h-5 w-5 text-rose-600 dark:text-rose-300" />
            </div>
            <div>
              <h1 className="text-base md:text-xl font-black">{t('Language & Currency')}</h1>
              <p className="text-xs md:text-sm text-slate-600 dark:text-neutral-300">
                {account ? (selectedLang === 'bn' ? 'নির্বাচিত ভাষা আপনার অ্যাকাউন্টে সংরক্ষিত হবে।' : 'Your language selection is saved to your account after confirmation.') : (selectedLang === 'bn' ? 'নির্বাচিত ভাষা এই ব্রাউজারে সংরক্ষিত হবে।' : 'Your language selection is saved on this browser.')}
              </p>
            </div>
          </div>
        </div>

        <>
            {account&&<ReviewedAppearance field="language"/>}
            {/* Guest language is stored locally, not silently synced to an account. */}
            {!account&&<div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t('Interface Language')}</h2>
                {!loading && (
                  <span className="text-[10px] font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                    {t(account ? (configured ? 'Customized for your account' : 'Browser default — not customized for this account') : 'Saved on this browser')}
                  </span>
                )}
              </div>
              {loading ? (
                <PageLoader label={t('Loading your saved language…')} />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {languages.map((lang) => {
                    const isSelected = selectedLang === lang.id
                    const isSaving = saving && isSelected
                    return (
                      <button
                        key={lang.id}
                        onClick={() => { if (!isSelected || (account && !configured)) void selectLanguage(lang.id) }}
                        aria-pressed={isSelected}
                        disabled={loading || saving}
                        className={`w-full p-3.5 rounded-2xl border flex items-center justify-between text-left transition-all disabled:opacity-70 ${
                          isSelected
                            ? 'border-primary bg-rose-50/60 ring-2 ring-primary/20 shadow-xs'
                            : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-gray-900 hover:bg-slate-50 dark:hover:bg-card'
                        }`}
                      >
                        <div>
                          <span className={`text-xs font-black block ${isSelected ? 'text-primary' : 'text-slate-900 dark:text-neutral-100'}`}>
                            {lang.nativeName} ({lang.name})
                          </span>
                          <span className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block mt-0.5">{lang.region}</span>
                        </div>
                        {isSaving ? (
                          <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          </div>
                        ) : isSelected ? (
                          <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center">
                            <Check className="h-3.5 w-3.5 stroke-[3]" />
                          </div>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              )}
              {/* Real save error — verbatim from the server */}
              {saveError && (
                <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-red-500 shrink-0 mt-0.5" />
                  <p className="text-xs font-bold text-red-600">{saveError}</p>
                </div>
              )}
              <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                {selectedLang === 'bn' ? 'বাংলা হোম, নেভিগেশন, পণ্য খোঁজা, ক্যাটালগ, কার্ট, চেকআউট, অ্যাকাউন্ট, অর্ডারের ইতিহাস, RFQ, ফেরত, সহায়তা এবং ক্রেতা, সরবরাহকারী ও প্রশাসকের প্রধান নিয়ন্ত্রণে আংশিকভাবে উপলভ্য। অন্যান্য পৃষ্ঠা, বিক্রেতার পণ্যের বর্ণনা, নীতিমালা ও কিছু ফর্ম ইংরেজি বা মূল ভাষায় থাকবে।' : 'Bangla preview covers core Home, navigation, product search, catalog, cart, checkout, account, order history, RFQ, returns, help and primary buyer/supplier/admin controls. Other pages, seller content, policies and some fields still appear in English or the original language.'}
              </p>
            </div>

            }
            {/* Preferred Currency — real device-local preference (zustand persist) */}
            <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                <DollarSign className="h-4 w-4 text-primary" />
                {t('Wholesale Catalog Currency')}
              </h2>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {currencies.map((c) => {
                  const isSelected = currentCurrency === c.code
                  return (
                    <button
                      key={c.code}
                      onClick={() => setCurrency(c.code as CurrencyCode)}
                      className={`p-3 rounded-2xl border text-left transition-all ${
                        isSelected
                          ? 'border-primary bg-rose-50/60 ring-2 ring-primary/20 shadow-xs'
                          : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-gray-900 hover:bg-slate-50 dark:hover:bg-card'
                      }`}
                    >
                      <span className="text-sm font-black font-mono text-primary block">{c.symbol}</span>
                      <span className={`text-xs font-bold block mt-0.5 ${isSelected ? 'text-primary' : 'text-slate-900 dark:text-neutral-100'}`}>{c.code}</span>
                    </button>
                  )
                })}
              </div>
              <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                {t('Currency is stored on this device only (it is not part of your account settings).')}
              </p>
            </div>
        </>
      </main>
    </div>
  )
}

export default LanguageSettingsPage
