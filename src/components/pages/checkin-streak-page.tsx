'use client'

import React, { useState, useEffect } from 'react'
import { monetaryRewardsAvailable, REWARD_REASON } from '@/lib/merchandising-availability'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { AccountGate } from '@/components/shared/account-gate'
import { Button } from '@/components/ui/button'
import {
  ArrowLeft, Flame, Calendar, Trophy, CheckCircle2, Gift, AlertCircle
} from 'lucide-react'

export function CheckinStreakPage() {
  const { navigate, goBack } = useNavigationStore()
  const { token, isAuthenticated } = useAuthStore()

  const [history, setHistory] = useState<any[]>([])
  const [currentStreak, setCurrentStreak] = useState(0)
  const [loading, setLoading] = useState(true)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [loadError, setLoadError] = useState('')

  // Deep links can mount before the boot session probe settles — keep loading briefly.
  useEffect(() => {
    if (isAuthenticated) {
      setLoading(false)
      return
    }
    const t = setTimeout(() => setLoading(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  useEffect(() => {
    if (!isAuthenticated) return
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}

    fetch('/api/rewards/checkin', { headers, credentials:'include' })
      .then(async res => {
        const data = await res.json().catch(() => null)
        if (res.status === 401 || res.status === 403) { setSessionExpired(true); return }
        if (data?.success && data.data) {
          setCurrentStreak(data.data.currentStreak || 0)
          setHistory(data.data.history || [])
        } else {
          setLoadError(data?.error || `Could not load your check-in streak (HTTP ${res.status}).`)
        }
      })
      .catch(() => setLoadError('Network error while loading your check-in streak. Check your connection and retry.'))
  }, [token,isAuthenticated])

  if (sessionExpired) {
    return <AccountGate title="Session expired" message="Your session has ended. Sign in again to view your check-in streak." />
  }
  if (!loading && !isAuthenticated) {
    return (
      <AccountGate
        title="Sign in to view your check-in streak"
        message="Your streak and check-in ledger come from your real account. Sign in to continue."
      />
    )
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <div className="sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 md:px-6 py-3.5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1.5 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition md:hidden">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex items-center gap-2">
            <Flame className="w-5 h-5 text-orange-500" />
            <h1 className="font-bold text-gray-900 dark:text-gray-100 text-base md:text-lg">Streak Milestones &amp; Logs</h1>
          </div>
        </div>

        <Button
          size="sm"
          disabled={!monetaryRewardsAvailable()}
          onClick={() => navigate('daily-checkin')}
          className="h-8 text-xs font-bold bg-orange-500 hover:bg-orange-600 text-white rounded-xl"
        >
          Check-in Now
        </Button>
      </div>

      <div className="flex-1 px-4 md:px-6 py-6 max-w-xl lg:max-w-4xl mx-auto w-full space-y-6 pb-24 md:pb-8">
        {/* Streak summary */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 md:p-8 border border-gray-100 dark:border-gray-800 shadow-sm text-center space-y-2">
          <p className="text-xs font-bold text-gray-400 dark:text-gray-500 dark:text-gray-400 uppercase tracking-wider">Current Consecutive Streak</p>
          <h2 className="text-4xl font-black text-orange-600">{currentStreak} Days</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500">
            {REWARD_REASON}
          </p>
        </div>

        {/* Checkin Log History */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-gray-400 dark:text-gray-500 dark:text-gray-400 uppercase tracking-wider px-1">
            Recent Check-in Ledger
          </h3>

          {loadError ? (
            <div className="bg-red-50 border border-red-200 rounded-3xl p-6 text-center text-red-600 text-xs font-bold flex items-center justify-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {loadError}
            </div>
          ) : history.length === 0 ? (
            <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-gray-100 dark:border-gray-800 text-center text-gray-400 dark:text-gray-500 dark:text-gray-400 text-xs">
              No previous check-in records found.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {history.map(item => (
                <div
                  key={item.id}
                  className="bg-white dark:bg-gray-900 rounded-2xl p-4 border border-gray-100 dark:border-gray-800 shadow-sm flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-gray-900 dark:text-gray-100">Day {item.streakCount} Streak Milestone</p>
                      <p className="text-[10px] text-gray-400 dark:text-gray-500 dark:text-gray-400">{item.checkinDate}</p>
                    </div>
                  </div>

                  <span className="text-xs font-extrabold text-orange-600">
                    +{item.pointsAwarded} Pts
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default CheckinStreakPage
