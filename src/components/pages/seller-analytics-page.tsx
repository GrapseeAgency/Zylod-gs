'use client';

import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigationStore } from '@/store/navigation-store';
import {SellerSalesInsights} from '@/components/shared/seller-sales-insights'
import { useAuthStore } from '@/store/auth-store';
import { AccountGate } from '@/components/shared/account-gate';
import { ArrowLeft, TrendingUp, DollarSign, Activity, Users, ShoppingCart, MousePointerClick, BellRing } from 'lucide-react'
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageLoader } from '@/components/ui/page-loader'
import {CommercialQuantities,type CommercialQuantitySummary} from '@/components/shared/commercial-quantity-summary'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'

interface AnalyticsData {
  overview: {
    gmv: number;
    totalOrders: number;
    unitsSold: number;
    grossPaidLineValueBDT:number;
    quantitySummary:CommercialQuantitySummary;
    lineCount:number;
    aov: number;
    conversionRate: number | null;
    pageViews: number | null;
  };
  period:{range:string;startDate:string|null;endDate:string|null;timezone:'UTC'};
  salesPerformance: { date: string; bdt: number }[];
  trafficSources: { source: string; percentage: number }[];
  topProducts: { id: string; name: string; unitsSold: number; revenue: number;grossPaidLineValueBDT:number;quantitySummary:CommercialQuantitySummary }[];
  restockDemand: {
    totalWatchers: number;
    products: {
      productId: string;
      productName: string;
      stockQuantity: number;
      unit: string;
      bundleSize:number|null;
      isActive: boolean;
      watchers: number;
      variantLabels: string[];
    }[];
  };
}

export function SellerAnalyticsPage(){const owner=useAuthStore(s=>s.user?.id),token=useAuthStore(s=>s.token);return <OwnerSalesPage key={JSON.stringify([owner,token])}/>}
function OwnerSalesPage() {
  const [legacyOpen,openLegacy]=useState(false);
  const navigate = useNavigationStore((state) => state.navigate);
  const goBack = useNavigationStore((state) => state.goBack);
  // Honesty fix: these are REAL supplier sales figures (GMV, orders, units) —
  // guests and non-supplier accounts get an account gate, never "৳0 GMV".
  const { isAuthenticated, user,token } = useAuthStore();
  const isAllowedRole = isAuthenticated && user?.userType === 'supplier';
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [timeRange,setTimeRange]=useState('7d');
  const [customStart,setCustomStart]=useState(''),[customEnd,setCustomEnd]=useState('');
  const [appliedCustom,setAppliedCustom]=useState<{start:string;end:string}|null>(null);
  const query=timeRange==='custom'?(appliedCustom?'range=custom&'+new URLSearchParams(appliedCustom).toString():null):'range='+timeRange;
  const [authRequired, setAuthRequired] = useState(false);

  // Deep links can mount before the boot session probe settles.
  useEffect(() => {
    if (isAuthenticated) return;
    const t = setTimeout(() => setLoading(false), 1500);
    return () => clearTimeout(t);
  }, [isAuthenticated]);

  useEffect(() => {
    if(!isAuthenticated||!legacyOpen)return;
    if(!query){setData(null);setError('');setLoading(false);return;}
    const controller=new AbortController();let alive=true;
    const fetchAnalytics=async()=>{
      try{
        setLoading(true);setError('');setData(null);
        const res=await fetch('/api/supplier/analytics?'+query,{signal:controller.signal,credentials:'include',cache:'no-store',headers:token?{Authorization:'Bearer '+token}:{}});
        const json=await res.json().catch(()=>null);
        if(!alive)return;
        if(res.status===401||res.status===403){setAuthRequired(true);return;}
        setAuthRequired(false);
        if(res.ok&&json?.success&&json?.data?.ownerId===user?.id)setData(json.data);
        else setError(json?.error||'Failed to fetch analytics');
      }catch(e){if(alive&&!controller.signal.aborted)setError('Could not reach the analytics service');}
      finally{if(alive)setLoading(false);}
    };
    fetchAnalytics();return()=>{alive=false;controller.abort()};
  },[isAuthenticated,user?.id,query,legacyOpen,token]);

  const wrongRoleGate = (
    <AccountGate
      title="Supplier accounts only"
      message={`Seller analytics shows your store's real sales data — it belongs to supplier accounts, and you are signed in as a ${user?.userType}.`}
      showBecomeSupplier
    />
  );
  const guestGate = (
    <AccountGate
      title="Seller sign-in required"
      message="Seller analytics shows your store's real sales figures. Sign in with a supplier account to continue."
    />
  );

  if (authRequired) {
    return isAuthenticated && user && !isAllowedRole ? wrongRoleGate : guestGate;
  }
  if (!loading && !isAuthenticated) {
    return guestGate;
  }
  if (isAuthenticated && user && !isAllowedRole) {
    return wrongRoleGate;
  }

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-20 md:pb-8"
    >
      <header className="md:hidden sticky top-0 z-50 bg-white dark:bg-gray-900 border-b px-4 py-3 flex items-center gap-3">
        <button onClick={goBack} className="p-2 -ml-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800 dark:bg-gray-900">
          <ArrowLeft className="h-5 w-5 text-gray-700 dark:text-gray-300" />
        </button>
        <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Seller Analytics</h1>
      </header>

      <main className="p-4 space-y-6 md:p-6 md:max-w-5xl md:mx-auto md:pt-6">
        <SellerSalesInsights pane="overview"/>
        <details open={legacyOpen} onToggle={e=>openLegacy(e.currentTarget.open)} className="space-y-3"><summary className="min-h-11 rounded border px-3 py-2">Paid order lines (UTC) · পরিশোধিত অর্ডারের পণ্যের বিবরণ (UTC)</summary>
        <h1 className="hidden md:block text-2xl font-semibold text-gray-900 dark:text-gray-100">Seller Analytics</h1>
        <Tabs value={timeRange} onValueChange={value=>{setTimeRange(value);if(value==='custom')setAppliedCustom(null);}} className="w-full">
          <TabsList className="w-full grid grid-cols-4 bg-gray-200">
            <TabsTrigger value="today">Today</TabsTrigger>
            <TabsTrigger value="7d">7 Days</TabsTrigger>
            <TabsTrigger value="30d">30 Days</TabsTrigger>
            <TabsTrigger value="custom">Custom</TabsTrigger>
          </TabsList>
        </Tabs>
        {timeRange==='custom'&&<form className="grid grid-cols-1 sm:grid-cols-3 gap-3" onSubmit={e=>{e.preventDefault();setAppliedCustom({start:customStart,end:customEnd})}}>
          <label className="min-w-0 text-sm">From (UTC)<input className="block w-full min-w-0 border rounded-md bg-background p-2" aria-label="Report start date" type="date" required value={customStart} onChange={e=>setCustomStart(e.target.value)}/></label>
          <label className="min-w-0 text-sm">Through (UTC)<input className="block w-full min-w-0 border rounded-md bg-background p-2" aria-label="Report end date" type="date" required min={customStart||undefined} value={customEnd} onChange={e=>setCustomEnd(e.target.value)}/></label>
          <Button type="submit" className="self-end min-h-11">Apply dates</Button>
          <p className="text-xs text-muted-foreground sm:col-span-3">Choose 1 to 366 calendar days, inclusive.</p>
        </form>}
        <p className="text-sm text-muted-foreground">Currently paid, non-cancelled/non-returned order-line values, grouped by recorded shipment placement in UTC. Before order discounts/refunds; not net earnings or cash.</p>
        {!query ? <p className="text-sm text-muted-foreground">Choose and apply a date range to view results.</p> : loading || !data ? (
          error ? (
            <div className="text-center py-14">
              <p className="text-sm text-gray-600 dark:text-gray-400 dark:text-gray-500">{error}</p>
            </div>
          ) : (
            <PageLoader />
          )
        ) : (
          <div className="space-y-6">
            <p className="text-sm font-medium">Report period: {data.period.startDate??"All time"}{data.period.endDate?" through "+data.period.endDate+" (UTC)":""}</p>
            <div className="grid grid-cols-2 gap-3">
              <Card className="border-l-4 border-l-primary shadow-sm">
                <CardContent className="p-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 font-medium uppercase">Paid line value</p>
                      <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 mt-1">
                        {formatSettlementBdt(data.overview.grossPaidLineValueBDT)}
                      </h3>
                    </div>
                    <div className="p-2 bg-red-50 rounded-lg">
                      <DollarSign className="h-4 w-4 text-primary" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardContent className="p-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 font-medium uppercase">Paid shipments</p>
                      <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 mt-1">
                        {data.overview.totalOrders.toLocaleString()}
                      </h3>
                    </div>
                    <div className="p-2 bg-primary/5 rounded-lg">
                      <ShoppingCart className="h-4 w-4 text-primary" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardContent className="p-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 font-medium uppercase">Recorded quantities</p>
                      <div className="text-sm font-bold text-gray-900 dark:text-gray-100 mt-1">
                        <CommercialQuantities summary={data.overview.quantitySummary}/>
                      </div>
                    </div>
                    <div className="p-2 bg-green-50 rounded-lg">
                      <Activity className="h-4 w-4 text-green-600" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardContent className="p-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 font-medium uppercase">Avg. paid line value per shipment</p>
                      <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 mt-1">
                        {formatSettlementBdt(data.overview.aov)}
                      </h3>
                    </div>
                    <div className="p-2 bg-amber-50 rounded-lg">
                      <TrendingUp className="h-4 w-4 text-amber-600" />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardContent className="p-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 font-medium uppercase">Conv. Rate</p>
                      <h3 className="text-lg font-bold mt-1">
                        {/* Not tracked yet — the API returns null and the UI
                            says so instead of showing an invented rate. */}
                        {data.overview.conversionRate != null ? `${data.overview.conversionRate}%` : <span className="text-sm text-gray-400 dark:text-gray-500 font-medium">Not available yet</span>}
                      </h3>
                    </div>
                    <div className="p-2 bg-green-50 rounded-lg">
                      <TrendingUp className="h-4 w-4 text-green-600" />
                    </div>
                  </div>
                </CardContent>
              </Card>
              
              <Card className="shadow-sm">
                <CardContent className="p-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 font-medium uppercase">Views</p>
                      <h3 className="text-lg font-bold mt-1">
                        {data.overview.pageViews != null ? data.overview.pageViews.toLocaleString() : <span className="text-sm text-gray-400 dark:text-gray-500 font-medium">Not available yet</span>}
                      </h3>
                    </div>
                    <div className="p-2 bg-purple-50 rounded-lg">
                      <Users className="h-4 w-4 text-purple-600" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card className="shadow-sm border-l-4 border-l-amber-400">
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex justify-between items-center">
                  <span className="flex items-center gap-2">
                    <BellRing className="h-4 w-4 text-amber-600" />
                    Restock Demand
                  </span>
                  {data.restockDemand.totalWatchers > 0 && (
                    <span className="px-2 py-0.5 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full">
                      {data.restockDemand.totalWatchers} active watch{data.restockDemand.totalWatchers===1?'':'es'}
                    </span>
                  )}
                </CardTitle>
                <CardDescription>
                  Current active restock watches, independent of report period
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.restockDemand.products.length === 0 ? (
                  <p className="text-sm text-gray-400 dark:text-gray-500 py-3 text-center">
                    No active restock watches right now — buyers watching your sold-out products will appear here.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.restockDemand.products.map((p) => (
                      <div
                        key={p.productId}
                        className="flex items-start gap-3 border border-gray-100 dark:border-gray-800 rounded-xl p-3 cursor-pointer hover:border-amber-200 transition"
                        onClick={() => navigate('edit-product', { productId: p.productId })}
                      >
                        <div className="flex-1 min-w-0">
                          <h4 className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{p.productName}</h4>
                          <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-0.5">
                            {p.isActive
                              ? p.stockQuantity <= 0
                                ? 'Out of stock'
                                : `${p.stockQuantity} ${reviewedPurchaseUnitLabel(p)} in stock`
                              : 'Listing hidden'}
                            {p.variantLabels.length > 0 && (
                              <span className="ml-1">
                                · waiting on {p.variantLabels.join(', ')}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0 px-2 py-1 rounded-full bg-amber-50 border border-amber-200">
                          <Users className="h-3 w-3 text-amber-600" />
                          <span className="text-xs font-bold text-amber-700">{p.watchers} watching</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Traffic Sources</CardTitle>
                <CardDescription>Where your buyers are coming from</CardDescription>
              </CardHeader>
              <CardContent>
                {data.trafficSources.length === 0 ? (
                  <p className="text-sm text-gray-400 dark:text-gray-500 py-3 text-center">
                    Traffic-source tracking is not available yet.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {data.trafficSources.map((source, index) => (
                      <div key={index} className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <MousePointerClick className="h-4 w-4 text-gray-400 dark:text-gray-500" />
                          <span className="text-sm font-medium">{source.source}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="w-24 h-2 bg-gray-100 dark:bg-gray-900 rounded-full overflow-hidden">
                            <div 
                              className="h-full bg-primary rounded-full" 
                              style={{ width: `${source.percentage}%` }}
                            />
                          </div>
                          <span className="text-sm font-semibold w-8 text-right">{source.percentage}%</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex justify-between items-center">
                  <span>Top Products</span>
                  <Button variant="link" className="text-primary p-0 h-auto text-sm" onClick={() => navigate('product-performance')}>
                    Product report
                  </Button>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {data.topProducts.length === 0 ? (
                  <p className="text-sm text-gray-400 dark:text-gray-500 py-3 text-center">
                    No paid product lines in this selected period.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {data.topProducts.map((product, index) => (
                      <div key={product.id} className="flex items-center gap-3 border-b border-gray-100 dark:border-gray-800 pb-3 last:border-0 last:pb-0">
                        <div className="h-12 w-12 bg-gray-100 dark:bg-gray-900 rounded-md flex items-center justify-center flex-shrink-0 text-gray-500 dark:text-gray-400 dark:text-gray-500 font-bold">
                          #{index + 1}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{product.name}</h4>
                          <div className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500"><CommercialQuantities summary={product.quantitySummary}/></div>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold text-gray-900 dark:text-gray-100">{formatSettlementBdt(product.grossPaidLineValueBDT)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
        </details>
      </main>
    </motion.div>
  );
}

export default SellerAnalyticsPage;
