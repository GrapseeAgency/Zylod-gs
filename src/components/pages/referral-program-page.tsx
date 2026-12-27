'use client'

import React, { useState, useEffect } from 'react'
import { OfferProgramPaused } from '@/components/shared/offer-program-paused'
import { monetaryRewardsAvailable, REWARD_REASON } from '@/lib/merchandising-availability'
import { motion } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AccountGate } from '@/components/shared/account-gate'
import {
  ArrowLeft, Users, Copy, Check, Share2,
  Gift, Sparkles, TrendingUp, ChevronRight
} from 'lucide-react'
import { toast } from 'sonner'

export function ReferralProgramPage() {
  const { navigate, goBack } = useNavigationStore()
  const { token, isAuthenticated } = useAuthStore()

  const [refData, setRefData] = useState<any>(null)
  const [friendCode, setFriendCode] = useState('')
  const [claiming, setClaiming] = useState(false)
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(true)
  // Honesty fix: the invite code and stats belong to the signed-in account —
  // guests get an account gate instead of "LOADING..." / "+0 Points".
  const [sessionExpired, setSessionExpired] = useState(false)

  // Deep links can mount before the boot session probe settles.
  useEffect(() => {
    if (isAuthenticated) return
    const t = setTimeout(() => setLoading(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  useEffect(() => {
    if (!isAuthenticated) return
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`

    fetch('/api/referrals', { headers })
      .then(res => res.json().then(data => ({ res, data })).catch(() => ({ res, data: null })))
      .then(({ res, data }) => {
        if (res.status === 401 || res.status === 403) { setSessionExpired(true); return }
        if (res.ok && data?.success && data?.data) {
          setRefData(data.data)
        } else if (!res.ok) {
          toast.error(data?.error || `Failed to load your referral code (${res.status})`)
        }
      })
      .catch(() => toast.error('Could not reach the server to load your referral code.'))
      .finally(() => setLoading(false))
  }, [isAuthenticated, token])

  const copyInvite = () => {
    if (!refData) return
    navigator.clipboard.writeText(refData.shareUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleClaimFriendCode = async () => {
    if (!friendCode.trim()) return
    try {
      setClaiming(true)
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (token) headers['Authorization'] = `Bearer ${token}`

      const res = await fetch('/api/referrals/claim', {
        method: 'POST',
        headers,
        body: JSON.stringify({ referralCode: friendCode.trim() }),
      })
      const data = await res.json()
      if (res.status === 401 || res.status === 403) { setSessionExpired(true); return }
      if (res.ok && data.success) {
        toast.success(data.message || 'Referral code claimed!')
        setFriendCode('')
      } else {
        toast.error(data.error || 'Failed to claim referral code')
      }
    } catch (err) {
      console.error(err)
    } finally {
      setClaiming(false)
    }
  }

  if (sessionExpired) {
    return <AccountGate title="Session expired" message="Your session is no longer valid. Sign in again to use the referral program." />
  }
  if (!loading && !isAuthenticated) {
    return (
      <AccountGate
        title="Sign in to use the referral program"
        message="Invite codes and referral rewards are tied to your account. Sign in to get your real invite code."
      />
    )
  }

  if (!monetaryRewardsAvailable()) return <OfferProgramPaused title="Referral rewards paused" reason={REWARD_REASON} historyPage="referral-earnings"><p>Previously recorded referral rewards: <strong>{loading?'Loading…':refData?.totalPointsEarned??'Unavailable'}</strong> points</p></OfferProgramPaused>

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Header */}
      <div className="md:hidden sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3.5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1.5 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <h1 className="font-bold text-gray-900 dark:text-gray-100 text-base">Refer &amp; Earn</h1>
          </div>
        </div>

        <button
          onClick={() => navigate('referral-earnings')}
          className="text-xs font-bold text-primary hover:underline"
        >
          Earnings History →
        </button>
      </div>

      <div className="flex-1 px-4 py-6 max-w-xl mx-auto w-full space-y-6 pb-24 md:px-6 md:py-8 md:max-w-3xl md:space-y-8 md:pb-10">
        <div className="hidden md:flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-6 h-6 text-primary" />
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Refer &amp; Earn</h1>
          </div>
          <button
            onClick={() => navigate('referral-earnings')}
            className="text-xs font-bold text-primary hover:underline"
          >
            Earnings History
          </button>
        </div>
        {/* Banner */}
        <div className="bg-gradient-to-r from-primary via-primary to-primary/80 rounded-3xl p-6 text-white shadow-md text-center space-y-2">
          <div className="flex items-center justify-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary/70">
            <Sparkles className="w-4 h-4 text-amber-300" />
            Merchant Referral Network
          </div>
          <h2 className="text-xl sm:text-2xl md:text-3xl font-black">Give ৳200, Get 500 Points</h2>
          <p className="text-xs text-primary/80 max-w-sm mx-auto">
            Invite fellow wholesale retailers and factory buyers. They get ৳200 voucher + 300 points, and you receive 500 points per registered business!
          </p>
        </div>

        {/* Your Invite Code Card */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-100 dark:border-gray-800 shadow-sm space-y-4 text-center">
          <h3 className="text-xs font-bold text-gray-400 dark:text-gray-500 dark:text-gray-400 uppercase tracking-wider">
            Your Unique Invite Code
          </h3>

          <div className="p-3.5 bg-slate-50 dark:bg-background border border-dashed border-primary/30 rounded-2xl flex items-center justify-between gap-3">
            <span className="font-mono font-black text-base sm:text-lg text-primary tracking-wider">
              {refData?.code || 'LOADING...'}
            </span>

            <Button
              size="sm"
              onClick={copyInvite}
              className="bg-primary hover:bg-primary/90 text-white font-bold text-xs rounded-xl gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied Link' : 'Copy Link'}
            </Button>
          </div>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
            <div className="bg-slate-50 dark:bg-background rounded-2xl p-3 border border-gray-100 dark:border-gray-800">
              <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 dark:text-gray-400 uppercase">Invited Businesses</p>
              <p className="text-lg font-black text-gray-900 dark:text-gray-100">{refData?.totalInvited ?? 0}</p>
            </div>
            <div className="bg-slate-50 dark:bg-background rounded-2xl p-3 border border-gray-100 dark:border-gray-800">
              <p className="text-[10px] font-bold text-gray-400 dark:text-gray-500 dark:text-gray-400 uppercase">Points Earned</p>
              <p className="text-lg font-black text-primary">+{refData?.totalPointsEarned ?? 0}</p>
            </div>
          </div>
        </div>

        {/* Claim Friend's Referral Code Card */}
        <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-gray-100 dark:border-gray-800 shadow-sm space-y-3">
          <h3 className="text-xs font-bold text-gray-400 dark:text-gray-500 dark:text-gray-400 uppercase tracking-wider">
            Have an Invite Code?
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500">
            Enter a colleague&apos;s code below to claim your ৳200 welcome voucher and 300 bonus points.
          </p>

          <div className="flex gap-2 pt-1">
            <Input
              placeholder="e.g. ZY-8492"
              value={friendCode}
              onChange={(e) => setFriendCode(e.target.value)}
              className="text-xs font-bold uppercase"
            />
            <Button
              onClick={handleClaimFriendCode}
              disabled={claiming || !friendCode.trim()}
              className="bg-primary hover:bg-primary/90 text-white text-xs font-bold px-5 rounded-xl shadow-sm"
            >
              {claiming ? 'Applying...' : 'Apply Code'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ReferralProgramPage
