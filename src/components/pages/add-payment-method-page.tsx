'use client'
import {MobileReferenceForm} from '@/components/shared/mobile-reference-book'
import {BankReferenceForm} from '@/components/shared/bank-reference-book'
import {CardReferenceAvailability,useReferenceWords} from '@/components/shared/card-reference-availability'

import React, { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { AccountGate } from '@/components/shared/account-gate'
import {
  ArrowLeft, CreditCard, Smartphone, Building2,
  Save, ShieldCheck, Loader2,
} from 'lucide-react'

type TabType = 'card' | 'mfs' | 'bank'

export function AddPaymentMethodPage() {
  const w=useReferenceWords()
  const { navigate, goBack } = useNavigationStore()
  const { isAuthenticated } = useAuthStore()
  const [activeTab, setActiveTab] = useState<TabType>('mfs')

  // Auth honesty: a payment method always belongs to an account — render the
  // sign-in gate for guests instead of a form whose POST could only 401.
  const [authChecking, setAuthChecking] = useState(true)
  useEffect(() => {
    if (isAuthenticated) { setAuthChecking(false); return }
    const t = setTimeout(() => setAuthChecking(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  // Gate guests — the doc contract above promises the honest sign-in gate.
  if (!authChecking && !isAuthenticated) {
    return (
      <AccountGate
        title="Sign in to add a payment method"
        message="A payment method always belongs to an account. Sign in to manage your own wallet and bank references. Card setup is unavailable."
      />
    )
  }

  return (
    <div className="min-h-screen bg-background pb-28 md:pb-8 text-slate-900 dark:text-neutral-100">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:hidden">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1 text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title="Back">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-base font-bold text-slate-900 dark:text-neutral-100">Add Payment Method</h1>
        </div>
      </header>

      <main className="px-4 py-5 md:px-6 md:py-6 space-y-5 md:space-y-6 max-w-lg mx-auto lg:max-w-3xl">
        {/* Method Switcher Tabs */}
        <div className="grid grid-cols-3 p-1 bg-slate-100 dark:bg-card rounded-2xl gap-1">
          <button
            type="button" aria-pressed={activeTab==='card'} onClick={() => setActiveTab('card')}
            className={`py-2 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'card' ? 'bg-white dark:bg-gray-900 text-primary shadow-xs' : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5" />
            {w('Card','কার্ড')}
          </button>
          <button
            onClick={() => setActiveTab('mfs')}
            className={`py-2 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'mfs' ? 'bg-white dark:bg-gray-900 text-primary shadow-xs' : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            MFS (bKash)
          </button>
          <button
            onClick={() => setActiveTab('bank')}
            className={`py-2 text-xs font-bold rounded-xl transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'bank' ? 'bg-white dark:bg-gray-900 text-primary shadow-xs' : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Bank
          </button>
        </div>

        {activeTab === 'card' && <CardReferenceAvailability />}
        {activeTab === 'mfs' && <MobileReferenceForm/>}

        {activeTab === 'bank' && <BankReferenceForm destination="payment-method"/>}

      </main>
    </div>
  )
}

export default AddPaymentMethodPage
