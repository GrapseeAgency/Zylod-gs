'use client'

import { useWebLocale } from '@/lib/web-locale'
import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import { useAuthStore } from '@/store/auth-store'
import { AccountGate } from '@/components/shared/account-gate'
import {
  LayoutDashboard, DollarSign, Users, Clock, ShoppingCart, TrendingUp, Package,
  ChevronRight, AlertCircle, BarChart3, Server, Database, Wifi, AlertTriangle,
  UserPlus, Star, MapPin, ArrowRight, ShieldAlert, ShieldCheck, RotateCcw, LayoutGrid, Settings, LifeBuoy,
  ClipboardList, Warehouse, MessageSquareQuote, Megaphone, ClipboardCheck, Route, Truck, ScrollText,
} from 'lucide-react'
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'

// ─── Types ────────────────────────────────────────────────────
interface DashboardData {
  platformOverview: {
    totalUsers: number
    activeSuppliers: number
    totalOrders: number
    totalRevenueBDT: number|null
    verifiedGrossOrderReceiptsBDT:number
    netRecordedOrderConsiderationBDT:number
    recordedRefundsBDT:number
    avgOrderValue: number
    totalProducts: number
    pendingApprovalsCount: number
    systemStatus: string
  }
  pendingApprovals: { supplierVerification: number; productApproval: number; total: number }
  recentActivity: { type: string; text: string; time: string }[]
  recentUsers: { id: string; label: string; userType: string; createdAt: string }[]
  recentOrders: { id: string; orderNumber: string; totalAmount: number; status: string; placedAt: string }[]
  growthData: { month: string; registrations: number; orders: number; revenue:number|null;verifiedReceipts:number }[]
  registrationsChart: { day: string; value: number }[]
  orderVolumeChart: { day: string; value: number }[]
  revenueChart: { day: string; value: number }[]
  verifiedReceiptChart:{day:string;value:number}[]
  categoryBreakdown: { category: string; products: number }[]
  topRegions: { region: string; users: number; addressCount:number;percentage: number }[]
  buyerAddressCount:number;reportTimezone:string
}

// ─── Animated Counter ─────────────────────────────────────────
function useAnimatedCounter(target: number, duration = 1200) {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let start = 0
    const step = target / (duration / 16)
    const timer = setInterval(() => {
      start += step
      if (start >= target) { setCount(target); clearInterval(timer) }
      else { setCount(Math.floor(start)) }
    }, 16)
    return () => clearInterval(timer)
  }, [target, duration])
  return count
}

function AnimatedStat({ value, isCurrency = false }: { value: number; isCurrency?: boolean }) {
  const animated = useAnimatedCounter(value)
  const { formatPrice } = useCurrencyStore()
  if (isCurrency) return <span>{formatPrice(value)}</span>
  return <span>{animated.toLocaleString('en-BD')}</span>
}

// ─── Time formatter ───────────────────────────────────────────
function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} hour${hours > 1 ? 's' : ''} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days > 1 ? 's' : ''} ago`
}

// ─── Static action nav (no data, just navigation targets) ─────
const QUICK_ADMIN_ACTIONS = [
  { title: 'Payment Verification', description: 'Verify bank/mobile transfers & mark orders paid', icon: ShieldCheck, page: 'admin-payments', badgeKey: 'paymentVerification' as string | null },
  { title: 'Manage Users', description: 'View & manage all platform users', icon: Users, page: 'admin-users', badgeKey: null as string | null },
  { title: 'Review Products', description: 'Approve & moderate products, inspect media', icon: Package, page: 'admin-products', badgeKey: 'productApproval' as string | null },
  { title: 'Orders Overview', description: 'Every order by status, buyer & fulfillment state', icon: ClipboardList, page: 'admin-orders', badgeKey: null as string | null },
  { title: 'Inventory Audit', description: 'Read-only stock oversight across suppliers', icon: Warehouse, page: 'admin-inventory', badgeKey: null as string | null },
  { title: 'RFQ Oversight', description: 'Every quote request, its quotes & closures', icon: MessageSquareQuote, page: 'admin-rfq', badgeKey: null as string | null },
  { title: 'Verify Suppliers', description: 'Review supplier applications', icon: TrendingUp, page: 'admin-suppliers', badgeKey: 'supplierVerification' as string | null },
  { title: 'Review Returns', description: 'Approve or reject buyer return requests', icon: RotateCcw, page: 'admin-returns', badgeKey: null as string | null },
  { title: 'Manage Categories', description: 'Create, edit & order marketplace categories', icon: LayoutGrid, page: 'admin-categories', badgeKey: null as string | null },
  { title: 'Review Complaints', description: 'Respond to buyer & supplier complaints', icon: AlertTriangle, page: 'admin-complaints', badgeKey: null as string | null },
  { title: 'Content & Deals', description: 'Home banners, flash & daily deals shoppers see', icon: Megaphone, page: 'admin-content', badgeKey: null as string | null },
  { title: 'Inspections', description: 'Buyer-requested quality checks on bulk orders', icon: ClipboardCheck, page: 'admin-inspections', badgeKey: null as string | null },
  { title: 'Delivery Ops', description: 'Create drivers, assign sub-orders, arm live tracking', icon: Truck, page: 'admin-deliveries', badgeKey: null as string | null },
  { title: 'Shipping Config', description: 'Zones, carriers & the weight-band price book', icon: Route, page: 'admin-shipping', badgeKey: null as string | null },
  { title: 'Support Threads', description: 'Reply to buyer support tickets as the platform', icon: LifeBuoy, page: 'admin-support-tickets', badgeKey: null as string | null },
  { title: 'System Settings', description: 'Platform settings incl. return window', icon: Settings, page: 'admin-settings', badgeKey: null as string | null },
  { title: 'Trust & Safety Reports', description: 'Review buyer/seller fraud & violations', icon: ShieldAlert, page: 'admin-reports', badgeKey: null as string | null },
  { title: 'Audit Trail', description: 'Every audited write with its before/after evidence', icon: ScrollText, page: 'admin-audit-logs', badgeKey: null as string | null },
]

// ─── Component ────────────────────────────────────────────────
export function AdminDashboardPage() {
  const {t,language}=useWebLocale()
  const { navigate } = useNavigationStore()
  const { formatPrice } = useCurrencyStore()
  const { user, isAuthenticated } = useAuthStore()
  const isAdmin = user?.userType === 'admin'
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  // Auth honesty: platform metrics are admin-only — gate guests and
  // non-admins instead of rendering zero KPIs as if they were real.
  const [authChecking, setAuthChecking] = useState(true)
  useEffect(() => {
    if (isAuthenticated) { setAuthChecking(false); return }
    const t = setTimeout(() => setAuthChecking(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  useEffect(() => {
    if (!isAuthenticated) { setLoading(false); return }
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    fetch('/api/admin/dashboard')
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) {
          if (!cancelled) setSessionExpired(true)
          return null
        }
        return res.json().catch(() => null)
      })
      .then(json => {
        if (cancelled) return
        if (json?.success) setData(json.data)
        else setLoadError(json?.error || 'The admin dashboard service did not return real data.')
      })
      .catch(() => { if (!cancelled) setLoadError('Network error — could not reach the admin dashboard service.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [isAuthenticated, reloadKey])

  const kpiCards = data ? [
    { title: 'Total Users', value: data.platformOverview.totalUsers, icon: Users, chartData: data.registrationsChart, chartType: 'line' as const },
    { title: 'Approved active suppliers', value: data.platformOverview.activeSuppliers, icon: TrendingUp, chartData: [], chartType: 'bar' as const },
    { title: 'Total Orders', value: data.platformOverview.totalOrders, icon: ShoppingCart, chartData: data.orderVolumeChart, chartType: 'line' as const },
    { title: 'Verified order receipts', value: data.platformOverview.verifiedGrossOrderReceiptsBDT, isCurrency: true, icon: DollarSign, chartData: data.verifiedReceiptChart, chartType: 'bar' as const },
    { title: 'Avg. booked order value', value: data.platformOverview.avgOrderValue, isCurrency: true, icon: BarChart3, chartData: [], chartType: 'line' as const },
  ] : []

  const activityIcon = (type: string) => {
    if (type === 'registration') return { Icon: UserPlus, color: 'text-green-600', bg: 'bg-green-50' }
    if (type === 'order') return { Icon: ShoppingCart, color: 'text-primary', bg: 'bg-red-50' }
    return { Icon: AlertCircle, color: 'text-amber-600', bg: 'bg-amber-50' }
  }

  // Auth gates — order matters: guests/wrong-role first, then expired session,
  // then a real load failure (never silent zeros).
  if (!authChecking && !isAuthenticated) {
    return (
      <AccountGate
        title={t("Sign in to view the admin dashboard")}
        message="Platform metrics, order receipts, and approval queues belong to administrator accounts. Sign in to continue."
      />
    )
  }
  if (!authChecking && isAuthenticated && user && !isAdmin) {
    return (
      <AccountGate
        title={t("Admin accounts only")}
        message={`The admin dashboard belongs to administrator accounts — you are signed in as a ${user.userType}.`}
      />
    )
  }
  if (sessionExpired) {
    return (
      <AccountGate
        title={t("Session expired")}
        message="Your admin session has ended. Sign in again with an administrator account to view platform metrics."
      />
    )
  }
  if (!loading && !data && loadError) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4">
        <div className="text-center space-y-3 max-w-md">
          <AlertTriangle className="h-10 w-10 mx-auto text-primary" />
          <p className="text-sm font-bold">{loadError}</p>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((k) => k + 1)}>{t("Retry")}</Button>
        </div>
      </div>
    )
  }

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="max-w-[1280px] mx-auto space-y-6 px-4 py-4">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('home')} className="text-muted-foreground hover:text-primary">
            <ArrowRight className="h-4 w-4 mr-1 rotate-180" />{" "}{t("Home")}
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{t("Admin Dashboard")}</h1>
            <p className="text-muted-foreground text-sm">{t("Platform overview & management")}</p>
          </div>
        </div>
        <Badge className="bg-primary hover:bg-[#C62828] dark:hover:bg-primary/90 text-white">{t("Admin Panel")}</Badge>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        {loading ? (
          [1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-40 rounded-xl" />)
        ) : (
          kpiCards.map((kpi, index) => (
            <motion.div key={kpi.title} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.1 }}>
              <Card className="overflow-hidden border-red-100">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardDescription className="text-xs font-medium">{kpi.title}</CardDescription>
                    <div className="bg-red-50 rounded-md p-1.5"><kpi.icon className="h-4 w-4 text-primary" /></div>
                  </div>
                  <CardTitle className="text-2xl font-bold tabular-nums">
                    <AnimatedStat value={kpi.value} isCurrency={kpi.isCurrency} />
                  </CardTitle>
                </CardHeader>
                <CardContent className="pb-2 pt-0">
                  <div className="h-[40px] w-full">
                    {kpi.chartData.length>0 ? <ResponsiveContainer width="100%" height="100%">
                      {kpi.chartType === 'line' ? (
                        <LineChart data={kpi.chartData}>
                          <Line type="monotone" dataKey="value" stroke="#E53935" strokeWidth={2} dot={false} />
                        </LineChart>
                      ) : (
                        <BarChart data={kpi.chartData}>
                          <Bar dataKey="value" fill="#E53935" radius={[2, 2, 0, 0]} />
                        </BarChart>
                      )}
                    </ResponsiveContainer> : <p className="text-xs text-muted-foreground">No dated series recorded</p>}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))
        )}
      </div>

      {/* Quick Admin Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {QUICK_ADMIN_ACTIONS.map((action, index) => {
          const badgeVal = action.badgeKey ? data?.pendingApprovals[action.badgeKey as keyof typeof data.pendingApprovals] : null
          return (
            <motion.div key={action.title} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.3 + index * 0.05 }}>
              <button type="button" className="w-full text-left bg-card border border-border rounded-xl hover:shadow-lg transition-all focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2 group overflow-hidden" onClick={() => navigate(action.page)}>
                <CardContent className="p-5 relative">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-[#E53935] to-[#C62828] opacity-10 rounded-bl-[80px]" />
                  <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-[#E53935] to-[#C62828] flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <action.icon className="h-6 w-6 text-white" />
                  </div>
                  <h3 className="font-semibold text-sm">{t(action.title)}</h3>
                  <p className="text-xs text-muted-foreground mt-1">{t(action.description)}</p>
                  {badgeVal != null && badgeVal > 0 && (
                    <Badge className="mt-2 text-xs bg-primary text-white">{badgeVal} {t("pending")}</Badge>
                  )}
                  <div className="flex items-center gap-1 mt-3 text-primary text-xs font-medium group-hover:gap-2 transition-all">
                    <span>{t("Go")}</span> <ChevronRight className="h-3 w-3" />
                  </div>
                </CardContent>
              </button>
            </motion.div>
          )
        })}
      </div>

      {/* Growth Metrics */}
      <Card className="border-red-100">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2"><TrendingUp className="h-5 w-5 text-primary" />{" "}{t("Growth Metrics — Last 6 Months")}</CardTitle>
            <Button size="sm" variant="outline" className="border-primary text-primary hover:bg-red-50" onClick={() => navigate('admin-analytics')}>{t("View Full Analytics")}</Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Skeleton className="h-[160px]" /><Skeleton className="h-[160px]" /><Skeleton className="h-[160px]" />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-2">{t("Monthly Registrations")}</p>
                <div className="h-[160px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data?.growthData ?? []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="month" stroke="#999" fontSize={11} />
                      <YAxis stroke="#999" fontSize={11} />
                      <Tooltip formatter={(value: number) => [value, 'New Users']} contentStyle={{ borderRadius: '8px' }} />
                      <Bar dataKey="registrations" fill="#E53935" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-2">{t("Order Volume")}</p>
                <div className="h-[160px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data?.growthData ?? []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="month" stroke="#999" fontSize={11} />
                      <YAxis stroke="#999" fontSize={11} />
                      <Tooltip formatter={(value: number) => [value, 'Orders']} contentStyle={{ borderRadius: '8px' }} />
                      <Line type="monotone" dataKey="orders" stroke="#E53935" strokeWidth={2} dot={{ fill: '#E53935', r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-muted-foreground mb-2">Verified receipt trends (UTC)</p>
                <div className="h-[160px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data?.growthData ?? []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      <XAxis dataKey="month" stroke="#999" fontSize={11} />
                      <YAxis stroke="#999" fontSize={11} tickFormatter={(v) => formatPrice(v)} />
                      <Tooltip formatter={(value: number) => [formatPrice(value), 'Verified receipts']} contentStyle={{ borderRadius: '8px' }} />
                      <Bar dataKey="verifiedReceipts" fill="#E53935" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent Activity + Pending Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Activity */}
        <Card className="lg:col-span-2 border-red-100">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Clock className="h-5 w-5 text-primary" />{" "}{t("Recent Activity")}</CardTitle>
            <CardDescription>{t("Latest platform events")}</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-3">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-14 rounded-lg" />)}</div>
            ) : data?.recentActivity.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{t("No recent activity")}</p>
            ) : (
              <div className="space-y-3 max-h-[400px] overflow-y-auto">
                {data?.recentActivity.map((activity, i) => {
                  const { Icon, color, bg } = activityIcon(activity.type)
                  return (
                    <motion.div key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="flex items-start gap-3 p-3 rounded-lg border bg-gray-50 dark:bg-gray-950/50 hover:bg-red-50/20 transition-colors">
                      <div className={`h-9 w-9 rounded-full ${bg} flex items-center justify-center shrink-0`}><Icon className={`h-4 w-4 ${color}`} /></div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm">{activity.text}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{timeAgo(activity.time)}</p>
                      </div>
                    </motion.div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Pending Approvals */}
        <Card className="border-red-100">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><AlertCircle className="h-5 w-5 text-primary" />{" "}{t("Pending Approvals")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {loading ? (
              <div className="space-y-3">{[1, 2].map(i => <Skeleton key={i} className="h-20 rounded-lg" />)}</div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">{t("Supplier Verification")}</p>
                    <Badge className="bg-primary text-white text-xs">{data?.pendingApprovals.supplierVerification || 0}{" "}{t("pending")}</Badge>
                  </div>
                  <Button variant="outline" size="sm" className="w-full border-primary text-primary hover:bg-red-50 text-xs" onClick={() => navigate('admin-suppliers')}>
                    {t("Review All")}
                  </Button>
                </div>
                <Separator />
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">{t("Product Approval")}</p>
                    <Badge className="bg-primary text-white text-xs">{data?.pendingApprovals.productApproval || 0}{" "}{t("pending")}</Badge>
                  </div>
                  <Button variant="outline" size="sm" className="w-full border-primary text-primary hover:bg-red-50 text-xs" onClick={() => navigate('admin-products')}>
                    {t("Review All")}
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Top Regions + Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Regions */}
        <Card className="border-red-100">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><MapPin className="h-5 w-5 text-primary" />{" "}{t("Buyer address records by city")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {!loading&&data&&<p className="text-xs text-muted-foreground">{t("Share of all buyer address records:")} {data.buyerAddressCount.toLocaleString()}</p>}
            {loading ? (
              <div className="space-y-3">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-8" />)}</div>
            ) : data?.topRegions.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{t("No region data yet")}</p>
            ) : (
              data?.topRegions.map((region) => (
                <div key={region.region} className="flex items-center gap-3">
                  <MapPin className="h-4 w-4 text-primary shrink-0" />
                  <span className="text-sm font-medium w-24 shrink-0">{region.region}</span>
                  <div className="flex-1 bg-gray-100 dark:bg-gray-900 rounded-full h-3 overflow-hidden">
                    <motion.div initial={{ width: 0 }} animate={{ width: `${region.percentage}%` }} transition={{ duration: 0.8 }} className="h-full bg-primary rounded-full" />
                  </div>
                  <span className="text-sm font-semibold text-primary w-16 text-right">{region.addressCount.toLocaleString()}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Category Breakdown */}
        <Card className="border-red-100">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2"><LayoutDashboard className="h-5 w-5 text-primary" />{" "}{t("Category Breakdown")}</CardTitle>
              <Button size="sm" variant="outline" className="border-primary text-primary hover:bg-red-50" onClick={() => navigate('admin-categories')}>{t("Manage")}</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading ? (
              <div className="space-y-3">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-14 rounded-lg" />)}</div>
            ) : data?.categoryBreakdown.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">{t("No category data yet")}</p>
            ) : (
              data?.categoryBreakdown.map((cat) => (
                <button type="button" key={cat.category} className="w-full text-left flex items-center gap-3 p-3 min-h-11 rounded-lg border hover:bg-red-50/20 transition-colors focus-visible:outline-2 focus-visible:outline-primary" onClick={() => navigate('admin-categories')}>
                  <div className="h-8 w-8 rounded-lg bg-red-50 flex items-center justify-center shrink-0"><Package className="h-4 w-4 text-primary" /></div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{cat.category}</p>
                    <p className="text-xs text-muted-foreground">{cat.products} {t('products')}</p>
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </motion.div>
  )
}

export default AdminDashboardPage