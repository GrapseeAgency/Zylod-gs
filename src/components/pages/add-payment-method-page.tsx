'use client'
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
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Auth honesty: a payment method always belongs to an account — render the
  // sign-in gate for guests instead of a form whose POST could only 401.
  const [authChecking, setAuthChecking] = useState(true)
  useEffect(() => {
    if (isAuthenticated) { setAuthChecking(false); return }
    const t = setTimeout(() => setAuthChecking(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  // MFS form state
  const [mfsProvider, setMfsProvider] = useState<'bkash' | 'nagad' | 'rocket'>('bkash')
  const [mfsNumber, setMfsNumber] = useState('')

  // Bank form state
  const [bankName, setBankName] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [routingNumber, setRoutingNumber] = useState('')
  const [branchName, setBranchName] = useState('')
  const [accountHolder, setAccountHolder] = useState('')

  const handleAuthFail = () => {
    toast.error('Sign in first', { description: 'A payment method always belongs to an account.' })
    navigate('login')
  }

  const saveMfs = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/payment-methods/mobile-banking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ provider: mfsProvider, accountNumber: mfsNumber.trim() }),
      })
      const json = await res.json().catch(() => null)
      if (res.status === 201 || res.status === 200) {
        toast.success(`${mfsProvider === 'bkash' ? 'bKash' : mfsProvider === 'nagad' ? 'Nagad' : 'Rocket'} account linked`)
        navigate('payment-method')
        return
      }
      if (res.status === 401) return handleAuthFail()
      setError(json?.error || `The server refused (HTTP ${res.status}).`)
    } catch {
      setError('Network error — the wallet was NOT linked. Please retry.')
    } finally {
      setSaving(false)
    }
  }

  const saveBank = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/bank-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          bankName: bankName.trim(),
          accountNumber: accountNumber.trim(),
          accountHolderName: accountHolder.trim(),
          branchName: branchName.trim() || undefined,
          routingNumber: routingNumber.trim() || undefined,
        }),
      })
      const json = await res.json().catch(() => null)
      if (res.status === 201 || res.status === 200) {
        toast.success('Bank account linked')
        navigate('payment-method')
        return
      }
      if (res.status === 401) return handleAuthFail()
      setError(json?.error || `The server refused (HTTP ${res.status}).`)
    } catch {
      setError('Network error — the account was NOT linked. Please retry.')
    } finally {
      setSaving(false)
    }
  }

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
            type="button" aria-pressed={activeTab==='card'} onClick={() => {setError(null);setActiveTab('card')}}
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

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-2xl text-xs font-semibold text-red-800">
            {error}
          </div>
        )}

        {activeTab === 'card' && <CardReferenceAvailability />}
        {/* MFS Form */}
        {activeTab === 'mfs' && (
          <form onSubmit={saveMfs} className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-4">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">Mobile Financial Services</h2>

            <div className="flex gap-2">
              {[
                { id: 'bkash', label: 'bKash' },
                { id: 'nagad', label: 'Nagad' },
                { id: 'rocket', label: 'Rocket' },
              ].map((prov) => (
                <button
                  type="button"
                  key={prov.id}
                  onClick={() => setMfsProvider(prov.id as typeof mfsProvider)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-colors ${
                    mfsProvider === prov.id
                      ? 'bg-rose-50 text-primary border-primary'
                      : 'bg-slate-50 dark:bg-background text-slate-600 dark:text-neutral-400 border-slate-200 dark:border-neutral-800'
                  }`}
                >
                  {prov.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <label htmlFor="pm-mfs-number" className="text-xs font-semibold text-slate-700 dark:text-neutral-300">Wallet number</label>
              <Input
                id="pm-mfs-number"
                placeholder="01XXXXXXXXX"
                type="tel"
                value={mfsNumber}
                onChange={(e) => setMfsNumber(e.target.value)}
                className="h-11 rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 text-xs font-semibold"
                required
              />
              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-1">
                The server validates the Bangladeshi mobile format — an invalid number is refused with the real reason.
              </p>
            </div>

            <Button
              type="submit"
              disabled={saving}
              className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs shadow-md mt-2"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : 'Link Wallet'}
            </Button>
          </form>
        )}

        {/* Bank Form */}
        {activeTab === 'bank' && (
          <form onSubmit={saveBank} className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-4">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">Corporate Bank Account / L/C</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label htmlFor="pm-bank" className="text-xs font-semibold text-slate-700 dark:text-neutral-300">Bank name</label>
                <Input
                  id="pm-bank"
                  placeholder="e.g. Eastern Bank Ltd."
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="h-11 rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 text-xs font-semibold"
                  required
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="pm-acc-holder" className="text-xs font-semibold text-slate-700 dark:text-neutral-300">Account title / company</label>
                <Input
                  id="pm-acc-holder"
                  placeholder="e.g. Acme Industrial Supplies Ltd."
                  value={accountHolder}
                  onChange={(e) => setAccountHolder(e.target.value)}
                  className="h-11 rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 text-xs font-semibold"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="pm-acc-no" className="text-xs font-semibold text-slate-700 dark:text-neutral-300">Account number</label>
                <Input
                  id="pm-acc-no"
                  placeholder="100XXXXXXXXX"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  className="h-11 rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 text-xs font-semibold font-mono"
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="pm-routing" className="text-xs font-semibold text-slate-700 dark:text-neutral-300">Routing number</label>
                <Input
                  id="pm-routing"
                  placeholder="090270000"
                  value={routingNumber}
                  onChange={(e) => setRoutingNumber(e.target.value)}
                  className="h-11 rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 text-xs font-semibold font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="pm-branch" className="text-xs font-semibold text-slate-700 dark:text-neutral-300">Branch <span className="text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-normal">(optional)</span></label>
              <Input
                id="pm-branch"
                placeholder="e.g. Gulshan Corporate Branch"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="h-11 rounded-2xl bg-slate-50 dark:bg-background border-slate-200 dark:border-neutral-800 text-xs font-semibold"
              />
            </div>

            <Button
              type="submit"
              disabled={saving}
              className="w-full bg-primary hover:bg-primary/90 text-white font-bold h-12 rounded-2xl text-xs shadow-md mt-2"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : 'Link Bank Account'}
            </Button>
          </form>
        )}

      </main>
    </div>
  )
}

export default AddPaymentMethodPage
