'use client'

import React, { useState, useEffect, useRef, useCallback } from 'react'
import { overallOrderStatus } from '@/lib/order-overall-status'
import { useWebLocale } from '@/lib/web-locale'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { useCurrencyStore } from '@/store/currency-store'
import { AccountGate } from '@/components/shared/account-gate'
import { AccountVerificationCard } from './account-verification-card'
import {
  User, ShoppingBag, DollarSign, Wallet, Truck,
  Star, ShieldCheck, Scale, FileText, Bookmark, Clock,
  ChevronRight, Settings, Edit3, CheckCircle2, ArrowUpRight,
  CreditCard, Package, RefreshCw, BarChart3, Boxes, Building2,
  Search, Filter, MapPin, Phone, Mail, Globe, Calendar,
  TrendingUp, TrendingDown, AlertTriangle, CheckSquare, Activity,
  Heart, BookOpen, Layers, Archive, ArrowLeft, Plus, Minus,
  Download, Share2, Send, Eye, History, Receipt, Landmark,
  HelpCircle, ChevronDown, ChevronUp, Lock, Bell, Camera,
  Award, Banknote, Hash, Info, FileCheck2, UserCheck, Loader2,
  Check, X, Zap, Shield, Radio, HardHat, Factory, MessageSquare,
  ClipboardCheck, ShoppingCart, Wrench
} from 'lucide-react'

// ─── TYPE DEFINITIONS ────────────────────────────────────────────────────────
interface Order {
  id: string
  orderNumber: string
  placedAt: string
  totalAmount: number
  status: string
  shipmentCount: number
  supplierName?: string
}

interface SavedSupplier {
  id: string
  name: string
  category?: string
  rating?: number
  verificationStatus?: string
}

interface TradeCredit {
  limit: number
  used: number
  available: number
  tier: string
}

// ─── STAT MINI CARD ───────────────────────────────────────────────────────────
function StatMiniCard({
  icon: Icon,
  value,
  label,
  badge,
  trend,
  color = 'primary',
}: {
  icon: React.ElementType
  value: string
  label: string
  badge?: string
  trend?: { value: string; up: boolean }
  color?: string
}) {
  const {t}=useWebLocale()
  const iconColorMap: Record<string, string> = {
    primary: 'bg-rose-50 text-primary border-rose-100',
    emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    amber: 'bg-amber-50 text-amber-600 border-amber-100',
    sky: 'bg-sky-50 text-sky-600 border-sky-100',
    violet: 'bg-violet-50 text-violet-600 border-violet-100',
    slate: 'bg-slate-100 dark:bg-card text-slate-600 dark:text-neutral-400 border-slate-200 dark:border-neutral-800',
  }

  return (
    <div className="bg-white dark:bg-gray-900 rounded-3xl p-4 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
      <div className={`w-10 h-10 rounded-2xl border flex items-center justify-center ${iconColorMap[color] || iconColorMap.primary}`}>
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <div className="text-2xl font-black text-slate-900 dark:text-neutral-100 font-mono leading-none">{value}</div>
        {trend && (
          <div className={`flex items-center gap-1 mt-0.5 text-[10px] font-bold ${trend.up ? 'text-emerald-600' : 'text-rose-600'}`}>
            {trend.up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {trend.value}
          </div>
        )}
        <span className="text-[11px] font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block mt-1 uppercase tracking-wider">{t(label)}</span>
        {badge && (
          <span className="text-[10px] font-bold text-primary bg-rose-50 border border-rose-100 px-2 py-0.5 rounded-full mt-1 inline-block">
            {badge}
          </span>
        )}
      </div>
    </div>
  )
}

// ─── ORDER STATUS BADGE ─────────────────────────────────────────────────────
function OrderStatusBadge({ status }: { status: string }) {
  const {t}=useWebLocale()
  const map: Record<string, { label: string; className: string }> = {
    delivered: { label: 'Delivered', className: 'bg-emerald-50 text-emerald-700 border-emerald-100' },
    shipped: { label: 'In Transit', className: 'bg-sky-50 text-sky-700 border-sky-100' },
    partial: { label: 'Partial', className: 'bg-amber-50 text-amber-700 border-amber-100' },
    confirmed: { label: 'Confirmed', className: 'bg-sky-50 text-sky-700 border-sky-100' },
    packed: { label: 'packed', className: 'bg-sky-50 text-sky-700 border-sky-100' },
    processing: { label: 'Processing', className: 'bg-amber-50 text-amber-700 border-amber-100' },
    pending: { label: 'Pending', className: 'bg-slate-100 dark:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800' },
    cancelled: { label: 'Cancelled', className: 'bg-rose-50 text-rose-700 border-rose-100' },
    returned: { label: 'Returned', className: 'bg-violet-50 text-violet-700 border-violet-100' },
  }
  const s = map[status.toLowerCase()] || map.pending
  return (
    <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border ${s.className}`}>
      {t(s.label)}
    </span>
  )
}

// ─── MAIN BUYER PROFILE COMPONENT ─────────────────────────────────────────────
export function BuyerProfilePage() {
  const { t }=useWebLocale()
  const { navigate } = useNavigationStore()
  const { user, token, isAuthenticated, updateUser } = useAuthStore()
  const { formatPrice } = useCurrencyStore()

  // Tab state
  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'orders' | 'sourcing' | 'suppliers' | 'credit' | 'wishlist' | 'compliance' | 'settings'
  >('dashboard')

  // Profile Data
  const [profileData, setProfileData] = useState<any>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [savedSuppliers, setSavedSuppliers] = useState<SavedSupplier[]>([])
  const [tradeCredit, setTradeCredit] = useState<TradeCredit | null>(null)
  const [completion, setCompletion] = useState<{ overallCompletionPct: number; sections: { name: string; label: string; isComplete: boolean }[] } | null>(null)
  const [loadingOrders, setLoadingOrders] = useState(false)
  const [ordersError,setOrdersError]=useState('')
  const [savedError,setSavedError]=useState('')
  const [avatarError,setAvatarError]=useState('')

  // Uploading avatar
  const avatarInputRef = useRef<HTMLInputElement>(null)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user?.avatarUrl || null)

  // UI
  const [orderSearch, setOrderSearch] = useState('')
  const [orderStatus, setOrderStatus] = useState('all')
  const [sessionExpired, setSessionExpired] = useState(false)
  const [gateLoading, setGateLoading] = useState(true)

  // Deep links can mount before the boot session probe settles — keep loading briefly.
  useEffect(() => {
    if (isAuthenticated) {
      setGateLoading(false)
      return
    }
    const t = setTimeout(() => setGateLoading(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  // ─── FETCH ──────────────────────────────────────────────────────────────────
  const fetchProfile = useCallback(async () => {
    if (!isAuthenticated || user?.userType!=='buyer') return
    try {
      const res = await fetch('/api/profile/me', {
        credentials:'include',
        ...(token?{headers:{Authorization:`Bearer ${token}`}}:{}),
      })
      if (res.status === 401 || res.status === 403) {
        setSessionExpired(true)
        return
      }
      if (res.ok) {
        const json = await res.json()
        if (json.data) {
          setProfileData(json.data)
          setAvatarUrl(json.data.avatarUrl || null)
        }
      }
    } catch {
      // Graceful
    }
  }, [token,isAuthenticated,user?.id,user?.userType])

  const fetchCompletion = useCallback(async () => {
    if (!isAuthenticated || user?.userType!=='buyer') return
    try {
      const res = await fetch('/api/profile/completion-status', {
        credentials:'include',
        ...(token?{headers:{Authorization:`Bearer ${token}`}}:{}),
      })
      if (res.ok) {
        const json = await res.json()
        if (json?.data?.sections) setCompletion(json.data)
      }
    } catch {
      // Graceful
    }
  }, [token,isAuthenticated,user?.id,user?.userType])

  const fetchOrders = useCallback(async () => {
    if (!isAuthenticated || user?.userType!=='buyer') return
    setLoadingOrders(true);setOrdersError('')
    try {
      const params = new URLSearchParams({
        limit: '20',
        ...(orderStatus !== 'all' ? { status: orderStatus } : {}),
        ...(orderSearch ? { search: orderSearch } : {}),
      })
      const res = await fetch(`/api/orders/my-orders?${params.toString()}`, {
        credentials:'include',
        ...(token?{headers:{Authorization:`Bearer ${token}`}}:{}),
      })
      if (res.ok) {
        const json = await res.json()
        if(!Array.isArray(json.data))throw new Error('Could not load your order history.')
        setOrders(json.data.filter((o:any)=>o.id&&typeof o.total_amount==='number'&&o.placed_at).map((o:any)=>{
          const shipments=Array.isArray(o.sub_orders)?o.sub_orders:[]
          const statuses=shipments.map((x:any)=>x.status)
          const status=overallOrderStatus(statuses)
          const suppliers=Array.from(new Set(shipments.map((x:any)=>x.supplier?.company_name).filter(Boolean))).join(', ')
          return {id:o.id,orderNumber:o.order_number,placedAt:o.placed_at,totalAmount:o.total_amount,status,shipmentCount:shipments.length,supplierName:suppliers}
        }))
      } else throw new Error(`Could not load your order history (HTTP ${res.status}).`)
    } catch(e) {setOrders([]);setOrdersError(e instanceof Error?e.message:'Could not load your order history.')}
    finally {setLoadingOrders(false)}
  }, [token,isAuthenticated,user?.id,user?.userType,orderStatus,orderSearch])

  const fetchSavedSuppliers = useCallback(async () => {
    if(!isAuthenticated||user?.userType!=='buyer')return
    setSavedError('')
    try{
      const res=await fetch('/api/buyer/favorite-suppliers',{credentials:'include',...(token?{headers:{Authorization:`Bearer ${token}`}}:{})})
      const json=await res.json().catch(()=>null)
      if(!res.ok||!Array.isArray(json?.data))throw new Error(json?.error||'Could not load followed suppliers.')
      setSavedSuppliers(json.data.map((row:any)=>row.supplier).filter((supplier:any)=>supplier?.id).map((supplier:any)=>({id:supplier.id,name:supplier.companyName,rating:supplier.ratingAvg,verificationStatus:supplier.verificationStatus})))
    }catch(e){setSavedSuppliers([]);setSavedError(e instanceof Error?e.message:'Could not load followed suppliers.')}
  },[token,isAuthenticated,user?.id,user?.userType])

  const fetchTradeCredit = useCallback(async () => {
    if (!isAuthenticated || user?.userType!=='buyer') return
    try {
      const res = await fetch('/api/profile/credits', {
        credentials:'include',
        ...(token?{headers:{Authorization:`Bearer ${token}`}}:{}),
      })
      if (res.ok) {
        const json = await res.json()
        setTradeCredit(json.data || null)
      }
    } catch {
      // Graceful
    }
  }, [token,isAuthenticated,user?.id,user?.userType])

  useEffect(() => {
    fetchProfile()
    fetchOrders()
    fetchSavedSuppliers()
    fetchTradeCredit()
    fetchCompletion()
  }, [fetchProfile, fetchOrders, fetchSavedSuppliers, fetchTradeCredit, fetchCompletion])

  // Avatar Upload
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !isAuthenticated) return

    setUploadingAvatar(true);setAvatarError('')
    try {
      const formData = new FormData()
      formData.append('photo', file)

      const res = await fetch('/api/profile/photo', {
        method: 'POST',
        credentials:'include',
        ...(token?{headers:{Authorization:`Bearer ${token}`}}:{}),
        body: formData,
      })

      if (!res.ok)throw new Error((await res.json().catch(()=>null))?.error||'Could not save profile photo.')
      if (res.ok) {
        const json = await res.json()
        if (json.data?.avatarUrl) {
          setAvatarUrl(json.data.avatarUrl)
          if (updateUser) {
            updateUser({ avatarUrl: json.data.avatarUrl })
          }
        }
      }
    } catch (err) {
      setAvatarError(err instanceof Error?err.message:'Could not save profile photo.')
    } finally {
      setUploadingAvatar(false)
    }
  }

  const buyerName = profileData?.buyerProfile?.businessName || profileData?.buyerProfile?.fullName || user?.fullName || 'Wholesale Buyer'
  const creditUsed = tradeCredit?.used ?? 0
  const creditLimit = tradeCredit?.limit ?? 0
  const creditAvailable = tradeCredit?.available ?? 0
  const creditPct = creditLimit > 0 ? Math.min(100, (creditUsed / creditLimit) * 100) : 0
  const totalOrdersCount = profileData?.stats?.totalOrders ?? null
  const emailVerified=profileData?.isEmailVerified??user?.isEmailVerified??false
  const phoneVerified=profileData?.isPhoneVerified??user?.isPhoneVerified??false

  // ─── AUTH GATE (user-scoped data: profile, orders, credits) ─────────────────
  if (sessionExpired) {
    return <AccountGate title={t("Session expired")} message="Your session has ended. Sign in again to view your buyer profile." />
  }
  if (!gateLoading && !isAuthenticated) {
    return (
      <AccountGate
        title={t("Sign in to view your buyer profile")}
        message="Your buyer profile shows your real orders, saved suppliers and trade credit. Sign in to continue."
      />
    )
  }
  if (isAuthenticated && user && user.userType !== 'buyer') {
    return (
      <AccountGate
        title={t("Buyer accounts only")}
        message={`The buyer profile belongs to buyer accounts — you are signed in as a ${user.userType}.`}
      />
    )
  }

  // ─── RENDER ─────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100 pb-28 md:pb-8">
      {/* Hidden file input for avatar upload */}
      <input
        type="file"
        ref={avatarInputRef}
        onChange={handleAvatarUpload}
        accept="image/*"
        className="hidden"
      />

      {/* Header */}
      <header className="sticky top-0 z-40 bg-white dark:bg-gray-900/95 backdrop-blur-md border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs flex items-center justify-between md:hidden">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('home')} className="min-h-11 min-w-11 inline-flex justify-center items-center text-slate-700 dark:text-neutral-300" title={t("Home")}>
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <span className="text-lg font-black tracking-tight text-primary">Zylod</span>
            <span className="text-[9px] font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400 block -mt-0.5 uppercase tracking-widest">
              {t("Buyer Portal")}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate('notification-preferences')}
            className="w-11 h-11 rounded-full bg-slate-100 dark:bg-card flex items-center justify-center text-slate-700 dark:text-neutral-300 relative"
            title={t("Notifications")}
          >
            <Bell className="h-4 w-4" />
          </button>
          <button
            onClick={() => navigate('account-settings')}
            className="w-11 h-11 rounded-full bg-slate-100 dark:bg-card flex items-center justify-center text-slate-700 dark:text-neutral-300"
            title="Settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="max-w-lg mx-auto lg:max-w-5xl">
        {/* ─── BUYER HERO IDENTITY CARD ──────────────────────────────── */}
        <div className="bg-white dark:bg-gray-900 border-b border-slate-200 dark:border-neutral-800">
          <div className="h-28 md:h-36 bg-gradient-to-br from-slate-200 via-slate-300 to-rose-200 dark:from-neutral-900 dark:via-neutral-800 dark:to-rose-950 relative overflow-hidden">
            <div className="absolute top-3 left-3">
              <span className="bg-black/40 backdrop-blur-md text-white text-[10px] font-bold px-2.5 py-1 rounded-full border border-white/20 flex items-center gap-1.5">
                <ShieldCheck className="h-3 w-3 text-emerald-400" />
                {t(emailVerified&&phoneVerified?'Email and phone verified':emailVerified?'Email verified':phoneVerified?'Phone verified':'Contact not verified')}
              </span>
            </div>
          </div>

          <div className="px-4 pb-4 -mt-10 space-y-4">
            <div className="flex items-end justify-between">
              {/* Avatar */}
              <div className="relative group">
                <div className="w-20 h-20 rounded-2xl bg-white dark:bg-gray-900 border-4 border-white shadow-lg overflow-hidden ring-2 ring-rose-100 flex items-center justify-center bg-slate-100 dark:bg-card">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={buyerName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="h-8 w-8 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
                  )}
                </div>
                <button
                  type="button" aria-label={t("Change profile photo")} onClick={()=>avatarInputRef.current?.click()} disabled={uploadingAvatar}
                  className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-primary transition-opacity rounded-2xl flex items-center justify-center text-white text-xs font-bold"
                >
                  {uploadingAvatar ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
                </button>
              </div>

              <div className="flex gap-2 flex-wrap justify-end min-w-0 max-w-[60%]">
                <Button
                  variant="outline"
                  onClick={() => navigate('edit-profile')}
                  className="min-h-11 px-3 rounded-xl text-xs font-bold text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 flex items-center gap-1.5 hover:border-primary hover:text-primary"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  {t("Edit Profile")}
                </Button>
                <Button
                  onClick={() => navigate('wholesale-catalog')}
                  className="min-h-11 px-3 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-white shadow-xs flex items-center gap-1.5"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  {t("Browse Catalog")}
                </Button>
              </div>
            </div>

            {avatarError&&<p role="alert" className="text-sm text-destructive">{avatarError}</p>}
            {/* Identity */}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-black text-slate-900 dark:text-neutral-100 tracking-tight">{buyerName}</h1>
                <span className="bg-rose-50 text-primary border border-rose-100 text-[10px] font-black px-2.5 py-0.5 rounded-full">
                  {t("Wholesale Buyer")}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 font-medium mt-0.5">
                {profileData?.email || user?.email || 'Active Account'}
              </p>
            </div>

            {/* Meta chips */}
            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-neutral-400 dark:text-neutral-500 flex-wrap">
              <span className="flex items-center gap-1.5 font-semibold">
                <MapPin className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
                Bangladesh
              </span>
              <span className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-neutral-200">
                <strong className="text-primary">{totalOrdersCount??'—'}</strong>{" "}{t("Orders Placed")}
              </span>
            </div>
          </div>
        </div>

        {/* t196 ACCOUNT VERIFICATION — the in-app remediation path for the
            COD gate. Sits between the identity hero and the tab nav so the
            buyer sees the verification state immediately. */}
        <AccountVerificationCard />

        {/* ─── TAB NAVIGATION (CLEAN ICONS, NO EMOJIS) ───────────────── */}
        <div className="sticky top-[57px] z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 shadow-xs">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar px-3 py-2">
            {[
              { key: 'dashboard', label: 'Dashboard', icon: BarChart3 },
              { key: 'orders', label: 'My Orders', icon: Package },
              { key: 'sourcing', label: 'Sourcing Hub', icon: Search },
              { key: 'suppliers', label: 'Saved Factories', icon: Building2 },
              { key: 'credit', label: 'Trade Credit', icon: CreditCard },
              { key: 'wishlist', label: 'Wishlist', icon: Heart },
              { key: 'compliance', label: 'Documents', icon: FileCheck2 },
              { key: 'settings', label: 'Settings', icon: Settings },
            ].map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key as typeof activeTab)}
                  className={`px-3.5 py-2 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-primary text-white shadow-xs font-black'
                      : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900 hover:bg-slate-50 dark:hover:bg-card'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t(tab.label)}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="px-4 py-4 md:px-6 md:py-6 space-y-4 md:space-y-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15 }}
              className="space-y-4"
            >
              {/* ═══════════════════════════════════════════════════════════
                  TAB 1: DASHBOARD
              ═══════════════════════════════════════════════════════════ */}
              {activeTab === 'dashboard' && (
                <>
                  {/* KPI Grid */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <StatMiniCard
                      icon={ShoppingBag}
                      value={totalOrdersCount==null?'—':String(totalOrdersCount)}
                      label={t("Total Orders")}
                      color="primary"
                    />
                    <StatMiniCard
                      icon={Building2}
                      value={savedError?'—':String(savedSuppliers.length)}
                      label={t("Followed suppliers")}
                      color="sky"
                    />
                    <StatMiniCard
                      icon={CreditCard}
                      value={creditLimit>0?formatPrice(creditAvailable):t('Unavailable')}
                      label={t("Trade Credit")}
                      color="emerald"
                    />
                    <StatMiniCard
                      icon={ShieldCheck}
                      value={t("Policy")}
                      label={t("Buyer protection")}
                      color="violet"
                    />
                  </div>

                  {/* Profile completion — real /api/profile/completion-status */}
                  {completion && (
                    <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs" data-testid="profile-completion-card">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <h2 className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t("Profile strength")}</h2>
                          <p className="text-sm text-slate-600 dark:text-neutral-400 dark:text-neutral-500 mt-1">
                            {completion.overallCompletionPct >= 100
                              ? 'Your profile is complete — buyers and suppliers can trust every detail.'
                              : 'Complete these to build trust with suppliers and speed up checkout.'}
                          </p>
                        </div>
                        <span className="text-2xl font-black text-primary tabular-nums shrink-0" data-testid="completion-pct">
                          {completion.overallCompletionPct}%
                        </span>
                      </div>
                      <div className="mt-3 h-2 rounded-full bg-slate-100 dark:bg-card overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${Math.max(3, completion.overallCompletionPct)}%` }}
                        />
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {completion.sections.map((s) => (
                          <span
                            key={s.name}
                            className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${
                              s.isComplete
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-amber-200 bg-amber-50 text-amber-700'
                            }`}
                          >
                            {s.isComplete ? '✓' : '○'} {s.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Procurement Quick Actions */}
                  <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
                    <h2 className="text-xs font-black uppercase tracking-wider text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                      {t("Procurement Quick Actions")}
                    </h2>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                      {[
                        { icon: ShoppingBag, label: 'Wholesale Catalog', sub: 'Verified products', page: 'wholesale-catalog', color: 'primary' },
                        { icon: Truck, label: 'Track Orders', sub: 'Shipment status', page: 'orders', color: 'sky' },
                        { icon: Scale, label: 'Dispute Center', sub: 'Trade protection', page: 'dispute-center', color: 'amber' },
                        { icon: Receipt, label: 'Invoices', sub: 'Order billing', page: 'order-invoice', color: 'emerald' },
                        { icon: FileCheck2, label: 'Return Request', sub: 'RMA support', page: 'return-request', color: 'violet' },
                        { icon: Building2, label: 'Factory Directory', sub: 'Verified suppliers', page: 'wholesale-catalog', color: 'slate' },
                      ].map(({ icon: Icon, label, sub, page, color }) => {
                        const colorMap: Record<string, string> = {
                          primary: 'text-primary border-rose-100 bg-rose-50',
                          sky: 'text-sky-600 border-sky-100 bg-sky-50',
                          amber: 'text-amber-600 border-amber-100 bg-amber-50',
                          emerald: 'text-emerald-600 border-emerald-100 bg-emerald-50',
                          violet: 'text-violet-600 border-violet-100 bg-violet-50',
                          slate: 'text-slate-600 dark:text-neutral-400 border-slate-200 dark:border-neutral-800 bg-slate-100 dark:bg-card',
                        }

                        return (
                          <button
                            key={label}
                            onClick={() => navigate(page)}
                            className="p-3.5 bg-slate-50 dark:bg-background hover:bg-white dark:bg-gray-900 rounded-2xl border border-slate-100 dark:border-neutral-800 hover:border-slate-200 text-left space-y-1 transition-all group hover:shadow-xs"
                          >
                            <div className={`w-8 h-8 rounded-xl border flex items-center justify-center group-hover:scale-105 transition-transform ${colorMap[color]}`}>
                              <Icon className="h-4 w-4" />
                            </div>
                            <h3 className="text-xs font-bold text-slate-900 dark:text-neutral-100 group-hover:text-primary leading-snug">{label}</h3>
                            <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t(sub)}</p>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* ═══════════════════════════════════════════════════════════
                  TAB 2: MY ORDERS
              ═══════════════════════════════════════════════════════════ */}
              {activeTab === 'orders' && (
                <>
                  <div className="space-y-3">
                    <div className="relative">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-neutral-500 dark:text-neutral-400 pointer-events-none" />
                      <Input
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        placeholder={t("Search orders...")}
                        className="h-12 pl-10 rounded-2xl bg-white dark:bg-gray-900 border-slate-200 dark:border-neutral-800 text-xs font-semibold shadow-2xs"
                      />
                    </div>

                    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                      {['all', 'pending', 'confirmed', 'packed', 'shipped', 'delivered', 'partial', 'cancelled', 'returned'].map((s) => (
                        <button
                          key={s}
                          onClick={() => setOrderStatus(s)}
                          aria-pressed={orderStatus===s}
                          className={`min-h-11 focus-visible:outline-2 focus-visible:outline-primary px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap capitalize transition-colors ${
                            orderStatus === s
                              ? 'bg-primary text-white shadow-xs'
                              : 'bg-white dark:bg-gray-900 text-slate-600 dark:text-neutral-400 border border-slate-200 dark:border-neutral-800 hover:bg-slate-50 dark:hover:bg-card'
                          }`}
                        >
                          {t(s==='all'?'All Orders':s)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {ordersError ? <div role="alert" className="text-sm text-destructive space-y-2"><p>{t(ordersError)}</p><Button variant="outline" onClick={fetchOrders} className="min-h-11">{t("Retry")}</Button></div> : loadingOrders ? (
                    <div className="space-y-3">
                      {Array.from({ length: 3 }).map((_, i) => (
                        <div key={i} className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 animate-pulse space-y-3">
                          <div className="h-4 bg-slate-100 dark:bg-card rounded w-2/3" />
                          <div className="h-3 bg-slate-100 dark:bg-card rounded w-1/3" />
                        </div>
                      ))}
                    </div>
                  ) : orders.length > 0 ? (
                    <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                      {orders.map((order) => (
                        <div
                          key={order.id}
                          className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3 text-left"
                        >
                          <div className="flex items-start justify-between">
                            <div>
                              <h3 className="text-sm font-black text-slate-900 dark:text-neutral-100">
                                #{order.orderNumber}
                              </h3>
                              <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
                                {order.supplierName || t('Supplier')} • {order.shipmentCount} {t('shipments')}
                              </p>
                            </div>
                            <OrderStatusBadge status={order.status} />
                          </div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500 font-mono">
                              {new Date(order.placedAt).toLocaleDateString()}
                            </span>
                            <span className="font-black text-slate-900 dark:text-neutral-100">{formatPrice(order.totalAmount)}</span>
                          </div>
                          <div className="flex items-center gap-2 pt-2 border-t border-slate-50">
                            <Button
                              onClick={() => navigate('track-order', { orderId: order.id })}
                              className="flex-1 bg-slate-100 dark:bg-card hover:bg-rose-50 text-slate-700 dark:text-neutral-300 hover:text-primary font-bold min-h-11 rounded-xl text-[11px]"
                            >
                              {t("Track")}
                            </Button>
                            <Button
                              onClick={() => navigate('order-invoice-download', { orderId: order.id })}
                              className="flex-1 bg-slate-100 dark:bg-card hover:bg-rose-50 text-slate-700 dark:text-neutral-300 hover:text-primary font-bold min-h-11 rounded-xl text-[11px]"
                            >
                              {t("Invoice")}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-gray-900 rounded-3xl p-12 border border-slate-200 dark:border-neutral-800 text-center space-y-3">
                      <Package className="h-12 w-12 text-slate-200 mx-auto" />
                      <h3 className="text-sm font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t("No orders found")}</h3>
                      <Button onClick={() => navigate('wholesale-catalog')} className="bg-primary text-white font-bold h-10 rounded-xl text-xs px-6">
                        {t("Browse Wholesale Catalog")}
                      </Button>
                    </div>
                  )}
                </>
              )}

              {/* ═══════════════════════════════════════════════════════════
                  TAB 3: SOURCING HUB
              ═══════════════════════════════════════════════════════════ */}
              {activeTab === 'sourcing' && (
                <>
                  <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
                    <h2 className="text-sm font-black text-slate-900 dark:text-neutral-100 flex items-center gap-2">
                      <Search className="h-4 w-4 text-primary" />
                      {t("Browse by Industry Category")}
                    </h2>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 pt-2">
                      {[
                        { label: 'Industrial Machinery & Parts', icon: Wrench },
                        { label: 'Textiles & Apparel', icon: Package },
                        { label: 'Electronics & Electrical', icon: Zap },
                        { label: 'Construction Materials', icon: HardHat },
                        { label: 'Plastics & Packaging', icon: Boxes },
                        { label: 'Chemicals & Raw Materials', icon: Activity },
                      ].map(({ label, icon: Icon }) => (
                        <button
                          key={label}
                          onClick={() => navigate('wholesale-catalog')}
                          className="p-3.5 bg-slate-50 dark:bg-background hover:bg-rose-50 rounded-2xl border border-slate-100 dark:border-neutral-800 text-left space-y-1.5 transition-all group"
                        >
                          <Icon className="h-5 w-5 text-primary" />
                          <h3 className="text-xs font-bold text-slate-900 dark:text-neutral-100 group-hover:text-primary leading-snug">{label}</h3>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* ═══════════════════════════════════════════════════════════
                  TAB 4: SAVED SUPPLIERS
              ═══════════════════════════════════════════════════════════ */}
              {activeTab === 'suppliers' && (
                <>
                  {savedError ? <p role="alert" className="text-sm text-destructive">{t(savedError)}</p> : savedSuppliers.length > 0 ? (
                    <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:space-y-0">
                      {savedSuppliers.map((sup) => (
                        <div key={sup.id} className="bg-white dark:bg-gray-900 rounded-3xl p-4 border border-slate-200 dark:border-neutral-800 shadow-2xs flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-card border border-slate-200 dark:border-neutral-800 flex items-center justify-center text-slate-700 dark:text-neutral-300 font-black text-sm shrink-0">
                              <Building2 className="h-5 w-5 text-primary" />
                            </div>
                            <div>
                              <h3 className="text-xs font-black text-slate-900 dark:text-neutral-100">{sup.name}</h3>
                              <p className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{sup.category || 'Manufacturer'}</p>
                            </div>
                          </div>
                          <Button
                            variant="outline"
                            onClick={() => navigate('delivery-chat')}
                            className="h-8 px-3 text-xs font-bold rounded-xl border-slate-200 dark:border-neutral-800"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-gray-900 rounded-3xl p-10 border border-slate-200 dark:border-neutral-800 text-center space-y-3">
                      <Building2 className="h-12 w-12 text-slate-200 mx-auto" />
                      <h3 className="text-sm font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t("No saved factories yet")}</h3>
                      <p className="text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t("Follow supplier stores to build your shortlist.")}</p>
                      <Button onClick={() => navigate('wholesale-catalog')} className="bg-primary text-white font-bold h-10 rounded-xl text-xs px-6">
                        {t("Browse Verified Factories")}
                      </Button>
                    </div>
                  )}
                </>
              )}

              {/* ═══════════════════════════════════════════════════════════
                  TAB 5: TRADE CREDIT
              ═══════════════════════════════════════════════════════════ */}
              {activeTab === 'credit' && (
                <>
                  <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
                    <h2 className="text-sm font-black text-slate-900 dark:text-neutral-100 flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-primary" />
                      {t("Trade Credit Facility")}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-neutral-400 dark:text-neutral-500 leading-relaxed">
                      {t("Online trade credit is currently unavailable. Contact support for an existing arrangement.")}
                    </p>
                    <div className="bg-slate-50 dark:bg-background rounded-2xl p-4 border border-slate-100 dark:border-neutral-800 space-y-2">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("Credit Status")}</span>
                        <span className="font-bold text-emerald-600">{t("Online credit unavailable")}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("Payment Security")}</span>
                        <span className="font-bold text-slate-800 dark:text-neutral-200">{t("See buyer protection policy")}</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* ═══════════════════════════════════════════════════════════
                  TAB 6: WISHLIST
              ═══════════════════════════════════════════════════════════ */}
              {activeTab === 'wishlist' && (
                <>
                  <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-slate-200 dark:border-neutral-800 shadow-2xs text-center space-y-3">
                    <Heart className="h-10 w-10 text-slate-200 mx-auto" />
                    <h3 className="text-sm font-bold text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t("Your wishlist")}</h3>
                    <p className="text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400">{t("Open your saved products and current wishlist.")}</p>
                    <Button onClick={() => navigate('wishlist')} className="bg-primary text-white font-bold min-h-11 rounded-xl text-xs px-6">
                      {t("View wishlist")}
                    </Button>
                  </div>
                </>
              )}

              {/* ═══════════════════════════════════════════════════════════
                  TAB 7: COMPLIANCE & DOCUMENTS
              ═══════════════════════════════════════════════════════════ */}
              {activeTab === 'compliance' && (
                <>
                  <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3">
                    <h2 className="text-sm font-black text-slate-900 dark:text-neutral-100 flex items-center gap-2">
                      <FileCheck2 className="h-4 w-4 text-primary" />
                      {t("Trade & Customs Documents")}
                    </h2>
                    <div className="space-y-2">
                      {[
                        { title: 'Commercial Invoices', page: 'order-invoice' },
                        { title: 'Customs Clearance Status', page: 'customs-clearance' },
                        { title: 'Import / Export Tracker', page: 'import-export-tracker' },
                      ].map(({ title, page }) => (
                        <button
                          key={title}
                          onClick={() => navigate(page)}
                          className="w-full flex items-center justify-between p-3.5 bg-slate-50 dark:bg-background hover:bg-slate-100 dark:bg-card dark:hover:bg-card rounded-2xl border border-slate-100 dark:border-neutral-800 text-left text-xs font-bold text-slate-800 dark:text-neutral-200"
                        >
                          <span>{t(title)}</span>
                          <ChevronRight className="h-4 w-4 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* ═══════════════════════════════════════════════════════════
                  TAB 8: ACCOUNT SETTINGS
              ═══════════════════════════════════════════════════════════ */}
              {activeTab === 'settings' && (
                <>
                  <div className="bg-white dark:bg-gray-900 rounded-3xl border border-slate-200 dark:border-neutral-800 shadow-2xs divide-y divide-slate-100 dark:divide-neutral-800 overflow-hidden">
                    <button
                      onClick={() => navigate('account-settings')}
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50 dark:bg-background dark:hover:bg-card"
                    >
                      <div className="flex items-center gap-3">
                        <Settings className="h-4 w-4 text-primary" />
                        <span className="text-xs font-bold text-slate-900 dark:text-neutral-100">{t("Manage All Settings")}</span>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    </button>
                    <button type="button" onClick={()=>navigate('language-settings')} className="w-full min-h-11 p-4 flex items-center justify-between text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"><span className="flex gap-3 items-center text-xs font-bold"><Globe className="h-4 w-4 text-primary"/>{t("Language & Currency")}</span><ChevronRight className="h-4 w-4"/></button>
                    <button
                      onClick={() => navigate('notification-preferences')}
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50 dark:bg-background dark:hover:bg-card"
                    >
                      <div className="flex items-center gap-3">
                        <Bell className="h-4 w-4 text-primary" />
                        <span className="text-xs font-bold text-slate-900 dark:text-neutral-100">{t("Notification Preferences")}</span>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    </button>
                    <button
                      onClick={() => navigate('chat-list')}
                      className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50 dark:bg-background dark:hover:bg-card"
                    >
                      <div className="flex items-center gap-3">
                        <MessageSquare className="h-4 w-4 text-primary" />
                        <span className="text-xs font-bold text-slate-900 dark:text-neutral-100">{t("Messages")}</span>
                      </div>
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  )
}
