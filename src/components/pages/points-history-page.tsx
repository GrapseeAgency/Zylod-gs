'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { monetaryRewardsAvailable, REWARD_REASON } from '@/lib/merchandising-availability'
import { motion } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AccountGate } from '@/components/shared/account-gate'
import {
  ArrowLeft, Coins, TrendingUp, TrendingDown,
  Clock, Filter, Gift
} from 'lucide-react'

export function PointsHistoryPage() {
  const { navigate, goBack } = useNavigationStore()
  const { token, isAuthenticated } = useAuthStore()

  const [activeType, setActiveType] = useState<string>('')
  const [transactions, setTransactions] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const fetchHistory = useCallback(async () => {
    if (!isAuthenticated) return
    try {
      setLoading(true)
      const headers: Record<string, string> = {}
      if (token) headers['Authorization'] = `Bearer ${token}`

      const query = activeType ? `?type=${activeType}` : ''
      const res = await fetch(`/api/rewards/history${query}`, { headers })
      if (res.status === 401 || res.status === 403) { setSessionExpired(true); return }
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || `Failed to load points history (${res.status})`)
      if (data.success && data.data) {
        setTransactions(data.data)
      } else {
        throw new Error('Your points ledger is unavailable right now.')
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load your points history')
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated, token, activeType])

  // Honesty fix: the ledger holds YOUR point transactions — guests get a gate,
  // never a fabricated "No point transactions found" page.
  useEffect(() => {
    if (isAuthenticated) return
    const t = setTimeout(() => setLoading(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  useEffect(() => {
    fetchHistory()
  }, [fetchHistory])

  if (sessionExpired) {
    return <AccountGate title="Session expired" message="Your session is no longer valid. Sign in again to view your points history." />
  }
  if (!loading && !isAuthenticated) {
    return (
      <AccountGate
        title="Sign in to view your points ledger"
        message="Every point you earn and redeem is recorded on your account. Sign in to see your real transaction history."
      />
    )
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Header */}
      <div className="sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3.5 flex items-center justify-between shadow-sm md:hidden">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1.5 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex items-center gap-2">
            <Coins className="w-5 h-5 text-amber-500" />
            <h1 className="font-bold text-gray-900 dark:text-gray-100 text-base">Points Transaction Ledger</h1>
          </div>
        </div>

        <Button
          size="sm"
          onClick={() => navigate('redeem-points')}
          className="h-8 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-xl"
        >
          Redeem
        </Button>
      </div>

      {/* Filter Tabs */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-2 flex items-center gap-2 overflow-x-auto md:px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {[
          { key: '', label: 'All Transactions' },
          { key: 'earn', label: 'Points Earned' },
          { key: 'redeem', label: 'Redemptions' },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveType(tab.key)}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition shrink-0 ${
              activeType === tab.key
                ? 'bg-amber-500 text-white shadow-sm'
                : 'bg-gray-100 dark:bg-gray-900 text-gray-600 dark:text-gray-400 hover:bg-gray-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="flex-1 px-4 py-4 max-w-xl mx-auto w-full space-y-3 pb-24 md:pb-8 md:px-6 md:max-w-3xl lg:max-w-5xl">
        <p role="status" className="rounded-xl border p-3 text-xs text-muted-foreground">{REWARD_REASON}</p>
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="bg-white dark:bg-gray-900 rounded-2xl p-4 border border-gray-100 dark:border-gray-800 animate-pulse space-y-2">
                <Skeleton className="h-4 w-1/2 rounded" />
                <Skeleton className="h-3 w-1/4 rounded" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="text-center py-16 text-gray-500 dark:text-gray-400 space-y-2">
            <Coins className="w-12 h-12 text-red-300 mx-auto" />
            <p className="font-bold text-sm text-gray-800 dark:text-gray-200">Could not load your points history</p>
            <p className="text-xs">{loadError}</p>
            <Button size="sm" onClick={fetchHistory} className="bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl">Try Again</Button>
          </div>
        ) : transactions.length === 0 ? (
          <div className="text-center py-16 text-gray-500 dark:text-gray-400 dark:text-gray-500 space-y-2">
            <Coins className="w-12 h-12 text-gray-300 mx-auto" />
            <p className="font-bold text-sm text-gray-800 dark:text-gray-200">No point transactions found</p>
            <p className="text-xs">{REWARD_REASON}</p>
          </div>
        ) : (
          <div className="space-y-3 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-3 md:space-y-0">
          {transactions.map(trx => {
            const isEarn = trx.type === 'earn'
            return (
              <div
                key={trx.id}
                className="bg-white dark:bg-gray-900 rounded-2xl p-4 border border-gray-100 dark:border-gray-800 shadow-sm flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${
                    isEarn ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'
                  }`}>
                    {isEarn ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-900 dark:text-gray-100 truncate">
                      {trx.description || (isEarn ? 'Points Earned' : 'Points Redeemed')}
                    </p>
                    <p className="text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400">
                      {new Date(trx.createdAt).toLocaleDateString('en-GB', {
                        day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
                      })}
                    </p>
                  </div>
                </div>

                <span className={`text-sm font-extrabold flex-shrink-0 ${
                  isEarn ? 'text-emerald-600' : 'text-amber-600'
                }`}>
                  {isEarn ? `+${trx.points}` : trx.points} Pts
                </span>
              </div>
            )
          })}
          </div>
        )}
      </div>
    </div>
  )
}

export default PointsHistoryPage
