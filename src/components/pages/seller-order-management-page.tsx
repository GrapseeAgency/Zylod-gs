'use client'
import {useReturnArchive} from '@/components/returns/use-return-archive'
import {ReturnArchiveControls} from '@/components/returns/return-archive-controls'
import {SellerPickingLabel} from '@/components/shared/seller-picking-label'
import type {OrderPickingIdentity} from '@/lib/order-picking-identity'
import { recordedPurchaseBasisLabel, type RecordedPurchaseBasis } from '@/lib/recorded-purchase-basis'
import { formatSettlementBdt } from '@/lib/settlement-display'

import { ReturnReceiptFacts, type ReturnReceiptMeasurements } from '@/components/shared/return-receipt-measurements';

/**
 * Seller Order Management — REAL subOrder list + LIVE order feed.
 *
 * Data: GET /api/supplier/orders (real subOrders for the session supplier,
 * real lowercase schema statuses, buyer display names only). Tabs map to the
 * REAL subOrder status values — unknown filters return the full list, so the
 * tabs here send exactly the API's valid values.
 *
 * Live: subscribes to the seller:<supplierProfileId> socket room via
 * useRealtimeRoom + GET /api/realtime/room-token. The supplierProfile id
 * comes from GET /api/profile/me (its projection exposes it since Task 51).
 * On a real order:new event the list refetches and a toast fires — no
 * fabricated rows are ever inserted client-side.
 *
 * Actions are real or absent: Accept Order PATCHes {status:'confirmed'}
 * (server-guarded), Reject navigates to the real cancellation page, Book
 * Courier navigates to the real fulfillment page. Export CSV exports the
 * orders ACTUALLY loaded in this view — client-side, no fake totals.
 */

import { useWebLocale } from '@/lib/web-locale'
import { inspectedRestockItems, ReturnRestockInput } from '@/components/shared/return-restock-input'
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigationStore } from '@/store/navigation-store';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { Search, Download, Package, Calendar, Radio, Wallet, ChevronDown, ChevronUp, Check, X, Hourglass, Undo2, PackageCheck } from 'lucide-react';
import { format } from 'date-fns';
import { useRealtimeRoom, type RealtimeRoomMessage } from '@/hooks/use-realtime-room';

/** REAL subOrders.status values (prisma/schema.prisma — Task 51-a contract). */
const STATUS_TABS: { value: string; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'packed', label: 'Packed' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'returned', label: 'Returned' },
];

const STATUS_CHIP: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-700',
  confirmed: 'bg-primary/10 text-primary',
  packed: 'bg-purple-100 text-purple-700',
  shipped: 'bg-cyan-100 text-cyan-700',
  delivered: 'bg-green-100 text-green-700',
  cancelled: 'bg-red-100 text-red-700',
  returned: 'bg-gray-200 text-gray-700 dark:text-gray-300',
};

/** REAL returnRequests.status values (prisma/schema.prisma — Task 59-a). */
const RETURN_STATUS_CHIP: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-700',
  approved: 'bg-primary/10 text-primary',
  rejected: 'bg-red-100 text-red-700',
  refunded: 'bg-emerald-100 text-emerald-700',
};

interface SupplierOrderRow {
  id: string;
  /** t229: PARENT order id — the fulfillment APIs resolve this, not the subOrder id. */
  orderId: string;
  orderNumber: string;
  createdAt: string;
  status: string;
  paymentStatus: string;
  buyerCompanyName: string;
  buyerName: string;
  moqPackCount: number;
  totalAmount: number;
  items: { id?:string; pickingIdentity?:OrderPickingIdentity|null; name: string; imageUrl: string | null; quantity: number; price: number; unit: string | null; purchaseBasis?: RecordedPurchaseBasis|null }[];
}

/** Real row shape of GET /api/seller/returns (Task 59-a). */
interface SellerReturnRow {
  id: string;
  returnNumber: string;
  orderId: string;
  orderNumber: string | null;
  orderPaymentStatus: string | null;
  status: string;
  shippingMethod: string;
  estimatedRefund: number;
  requestedLineValueBDT:number;
  recordedSupplierRefundFundingBDT:number|null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  /** THIS supplier's receipt of the returned goods (Task 60-a) — null until confirmed. */
  myReceipt: ReturnReceiptMeasurements & {
    itemsRestored: number;
    restoredValue: number;
    note: string | null;
    createdAt: string;
  } | null;
  items: {
    id: string;
    productName: string | null;
    pickingIdentity?:OrderPickingIdentity|null;
    unit: string | null;
    purchaseBasis?: RecordedPurchaseBasis|null;
    variant: string | null;
    quantity: number;
    orderedQuantity: number | null;
    reason: string;
    comments: string | null;
    estimatedItemValue: number;
  }[];
}

/** Real row shape of GET /api/seller/payments (Task 56-b). */
interface SellerPaymentRow {
  id: string;
  orderId: string;
  orderNumber: string;
  orderTotal: number;
  orderPaymentStatus: string;
  method: string;
  amount: number;
  status: string;
  transactionId: string | null;
  brand: string | null;
  submittedAt: string | null;
  paidAt: string | null;
  itemCount: number;
  itemSummary: string[];
}

export function SellerOrderManagementPage() {
  const {t,language}=useWebLocale()
  const { navigate } = useNavigationStore();
  const [orders, setOrders] = useState<SupplierOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [activeTab, setActiveTab] = useState('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedOrderSearch,setAppliedOrderSearch]=useState('')
  const [orderPage,setOrderPage]=useState<{total:number;hasMore:boolean;nextCursor:string|null}|null>(null)
  const [orderLoadingMore,setOrderLoadingMore]=useState(false),[orderMoreError,setOrderMoreError]=useState('')
  const orderSequence=useRef(0),orderAbort=useRef<AbortController|null>(null)

  const [sellerRoom, setSellerRoom] = useState<string | null>(null);

  // ── Payment-verification inbox (Task 56-b manual leg) ──────────────────
  const [payments, setPayments] = useState<SellerPaymentRow[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [paymentsOpen, setPaymentsOpen] = useState(true);
  const [verifyNotes, setVerifyNotes] = useState<Record<string, string>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  // ── Returns queue (Task 59-a — the seller leg of the real returns flow) ─
  const returnArchive=useReturnArchive<SellerReturnRow>('supplier');
  const {rows:returns,loading:returnsLoading,error:returnsError,refresh:fetchReturns,refreshOne:fetchOneReturn}=returnArchive;
  const orderOwner=returnArchive.owner
  const [searchOwner,setSearchOwner]=useState<string|null>(null),[ordersOwner,setOrdersOwner]=useState<string|null>(null)
  const currentOrderSearch=searchOwner===orderOwner?appliedOrderSearch:''
  const currentDraft=searchOwner===orderOwner?searchQuery:''
  useEffect(()=>{setSearchOwner(orderOwner);setSearchQuery('');setAppliedOrderSearch('');setOrders([]);setOrderPage(null);setOrdersOwner(null)},[orderOwner])

  const [returnsOpen, setReturnsOpen] = useState(true);
  // Task 60-a: receipt confirmation of the returned goods (restores stock).
  const [receiptConfirmFor, setReceiptConfirmFor] = useState<string | null>(null);
  const [receiptNotes, setReceiptNotes] = useState<Record<string, string>>({});
  const [restockDraft,setRestockDraft]=useState<Record<string,string>>({});
  const [confirmingReceiptId, setConfirmingReceiptId] = useState<string | null>(null);
  const [expandedReturnLines,setExpandedReturnLines]=useState<Record<string,boolean>>({});
  useEffect(()=>{setReceiptConfirmFor(null);setReceiptNotes({});setRestockDraft({});setExpandedReturnLines({})},[returnArchive.owner]);

  const fetchOrders = useCallback(async (tab: string,cursor?:string) => {
    orderAbort.current?.abort()
    if(!orderOwner){setAuthRequired(true);setOrders([]);setOrdersOwner(null);setOrderPage(null);setLoading(false);return}
    const controller=new AbortController();orderAbort.current=controller
    const seq=++orderSequence.current,append=Boolean(cursor)
    const active=()=>!controller.signal.aborted&&seq===orderSequence.current
    setOrderMoreError('')
    if(append)setOrderLoadingMore(true)
    else{setLoading(true);setError(null);setOrderPage(null);setOrderLoadingMore(false)}
    try {
      const params=new URLSearchParams({status:tab,limit:'30',...(currentOrderSearch?{q:currentOrderSearch}:{}),...(cursor?{cursor}:{})})
      const res=await fetch(`/api/supplier/orders?${params}`,{credentials:'include',signal:controller.signal,cache:'no-store'})
      const data=await res.json().catch(()=>null)
      if(!active())return
      if(res.status===401){setAuthRequired(true);setOrders([]);setOrderPage(null);return}
      if(!res.ok||!Array.isArray(data?.orders)){
        const message=data?.error||`Failed to load orders (HTTP ${res.status})`
        if(append)setOrderMoreError(message);else{setError(message);setOrders([])}
        return
      }
      setAuthRequired(false);setOrdersOwner(orderOwner)
      const received=data.orders as SupplierOrderRow[]
      setOrders(old=>append?Array.from(new Map([...old,...received].map(row=>[row.id,row])).values()):received)
      const p=data.pagination
      setOrderPage(p&&Number.isFinite(p.total)?{total:p.total,hasMore:Boolean(p.hasMore),nextCursor:p.nextCursor??null}:null)
    }catch(err){if(active()){const msg=err instanceof Error?err.message:'Network error while loading orders';if(append)setOrderMoreError(msg);else{setError(msg);setOrders([])}}}
    finally{if(active()){setLoading(false);setOrderLoadingMore(false)}}
  },[currentOrderSearch,orderOwner]);

  // Session seller room id — from the real profile projection (no fabrication).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/profile/me', { credentials: 'include' });
        if (!res.ok) return; // signed out → no live feed, honest
        const data = await res.json();
        const id = data?.data?.supplierProfile?.id;
        if (!cancelled && typeof id === 'string' && id.length > 0) setSellerRoom(`seller:${id}`);
      } catch {
        /* profile fetch failed — live feed stays off, list still works */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchPayments = useCallback(async () => {
    setPaymentsLoading(true);
    setPaymentsError(null);
    try {
      const res = await fetch('/api/seller/payments?status=pending', { credentials: 'include' });
      if (res.status === 401) {
        setPaymentsError('Sign in to see payment requests.');
        setPayments([]);
        return;
      }
      if (res.status === 403) {
        // No supplier profile — the section hides itself (nothing to verify).
        setPayments([]);
        return;
      }
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) {
        setPaymentsError(body?.error || `Failed to load payment requests (HTTP ${res.status})`);
        setPayments([]);
        return;
      }
      setPayments(Array.isArray(body.data) ? body.data : []);
    } catch {
      setPaymentsError('Network error while loading payment requests');
      setPayments([]);
    } finally {
      setPaymentsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPayments();
  }, [fetchPayments]);

  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const verifyPayment = useCallback(
    async (paymentId: string, action: 'verify' | 'reject') => {
      setVerifyingId(paymentId);
      try {
        const note = (verifyNotes[paymentId] || '').trim();
        const res = await fetch(`/api/seller/payments/${encodeURIComponent(paymentId)}/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(note ? { action, note } : { action }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          toast.error(body?.error || `Could not ${action} the payment (HTTP ${res.status})`);
          return;
        }
        const d = body?.data;
        toast.success(
          action === 'verify'
            ? `Payment verified — order is now ${d?.orderPaymentStatus ?? 'updated'}`
            : 'Payment rejected — the submission was marked failed',
          {
            description:
              action === 'verify' && d
                ? `৳${d.amountPaid} recorded against an order total of ৳${d.orderTotal}.`
                : undefined,
          }
        );
        setVerifyNotes((prev) => {
          const next = { ...prev };
          delete next[paymentId];
          return next;
        });
        void fetchPayments();
        void fetchOrders(activeTabRef.current);
      } catch {
        toast.error('Network error while verifying the payment');
      } finally {
        setVerifyingId(null);
      }
    },
    [verifyNotes, fetchPayments, fetchOrders]
  );

  /**
   * Task 60-a: confirm the returned goods physically arrived back at this
   * supplier's warehouse. THIS action (not the admin approval) is what
   * restores stock/soldCount for the supplier's own items — the API is the
   * source of truth; the toast reports its real numbers.
   */
  const confirmReceipt = useCallback(
    async (ret: SellerReturnRow) => {
      const returnId=ret.id
      const restockItems = inspectedRestockItems(ret.items, restockDraft);
      if (!restockItems) {
        toast.error(t('Enter zero or an exact quantity with up to two decimal places, no more than received.'));return
      }
      setConfirmingReceiptId(returnId);
      try {
        const note = (receiptNotes[returnId] || '').trim();
        const res = await fetch(`/api/seller/returns/${encodeURIComponent(returnId)}/confirm-receipt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({note,restockItems}),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          toast.error(body?.error || `Could not confirm receipt (HTTP ${res.status})`);
          return;
        }
        const d = body?.data;
        toast.success(body?.message || 'Receipt confirmed', {
          description: d
            ? `${d.itemsRestored} line(s) with resellable stock restored${d.subOrdersMarkedReturned?.length ? ` · ${d.subOrdersMarkedReturned.length} shipment(s) marked returned` : ''}`
            : undefined,
        });
        setReceiptConfirmFor(null);
        setReceiptNotes((prev) => {
          const next = { ...prev };
          delete next[returnId];
          return next;
        });
        void fetchOneReturn(returnId);
        void fetchOrders(activeTabRef.current);
      } catch {
        toast.error('Network error while confirming receipt');
      } finally {
        setConfirmingReceiptId(null);
      }
    },
    [receiptNotes, fetchOneReturn, fetchOrders, restockDraft, t]
  );

  const onLiveEvent = useCallback(
    (message: RealtimeRoomMessage) => {
      if (message.event === 'order:new') {
        toast('New order received', { description: 'The list below has been refreshed.' });
        void fetchOrders(activeTabRef.current);
      }
      if (message.event === 'payment:submitted') {
        toast('New payment request received', { description: 'A buyer submitted a payment reference — verify it below.' });
        void fetchPayments();
      }
      if (message.event === 'payment:verified' || message.event === 'payment:rejected') {
        void fetchPayments();
      }
      if (message.event === 'return:new') {
        toast('New return request received', { description: 'A buyer filed a return that touches your goods — see the Returns queue.' });
        void fetchReturns();
      }
      if (message.event === 'return:received') {
        // Own confirmations and (for multi-supplier returns) the other
        // supplier's receipt both land here — refetch to reflect truth.
        void fetchReturns();
      }
    },
    [fetchOrders, fetchPayments, fetchReturns]
  );

  const { connected } = useRealtimeRoom(sellerRoom ? [sellerRoom] : [], {
    onEvent: onLiveEvent,
    enabled: Boolean(sellerRoom),
  });

  useEffect(() => {
    void fetchOrders(activeTab);
    return ()=>orderAbort.current?.abort()
  }, [activeTab, fetchOrders]);

  const filtered = ordersOwner===orderOwner?orders:[];

  const acceptOrder = async (parentOrderId: string, subOrderId:string) => {
    try {
      // t229: PATCH /api/supplier/orders/[id] resolves the PARENT order id.
      // This used to receive the subOrder id and 404 — Accept never worked.
      const res = await fetch(`/api/supplier/orders/${parentOrderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status: 'confirmed', subOrderId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body.error || `Could not confirm order (HTTP ${res.status})`);
        return;
      }
      toast.success('Shipment confirmed');
      void fetchOrders(activeTabRef.current);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Network error');
    }
  };

  const exportCsv = () => {
    if (filtered.length === 0) {
      toast.error('No orders in this view to export');
      return;
    }
    const header = 'Order Number,Date,Status,Payment,Buyer,Items,Total BDT';
    const rows = filtered.map((o) => {
      const cells = [
        o.orderNumber,
        o.createdAt,
        o.status,
        o.paymentStatus,
        o.buyerCompanyName,
        String(o.items?.length ?? 0),
        String(o.totalAmount),
      ];
      return cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',');
    });
    const blob = new Blob([`\uFEFF${header}\n${rows.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zylod-orders-${format(new Date(), 'yyyyMMdd-HHmm')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filtered.length} loaded shipment rows`);
  };

  if (authRequired) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center p-4">
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-8 max-w-sm w-full text-center">
          <Package className="w-12 h-12 mx-auto text-gray-300 mb-3" />
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-1">{t("Supplier sign-in required")}</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-4">{t("Sign in with a seller account to view your orders.")}</p>
          <button
            onClick={() => navigate('login')}
            className="min-h-11 px-6 bg-primary text-white rounded-lg font-medium w-full"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 pb-20 md:pb-8">
      <header className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 px-4 py-3 sticky top-0 z-10 flex flex-wrap gap-2 items-center justify-between">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100 flex flex-wrap min-w-0 items-center gap-2">
          {t("Order Management")}
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${
              connected ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 dark:bg-gray-900 text-gray-500 dark:text-gray-400'
            }`}
            title={connected ? 'Live order feed connected' : 'Live feed offline'}
          >
            <Radio className="w-3 h-3" /> {connected ? 'Live' : 'Offline'}
          </span>
        </h1>
        <button
          onClick={exportCsv}
          className="min-h-11 text-primary font-medium text-sm flex items-center gap-1"
        >
          <Download className="w-4 h-4" />{" "}{t("Export loaded CSV")}
        </button>
      </header>

      <div className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
        <div className="flex overflow-x-auto hide-scrollbar px-2">
          {[{ value: 'all', label: 'All' }, ...STATUS_TABS].map((tab) => (
            <button
              key={tab.value}
              onClick={() => setActiveTab(tab.value)} aria-pressed={activeTab===tab.value}
              className={`min-h-11 px-4 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                activeTab === tab.value
                  ? 'border-primary text-primary'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700'
              }`}
            >
              {t(tab.label)}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* ── Payment requests (Task 56-b) — real pending submissions ── */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-100 dark:border-gray-800 overflow-hidden">
          <button
            onClick={() => setPaymentsOpen((o) => !o)}
            className="min-h-11 w-full px-4 py-3 flex items-center justify-between text-left"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
              <Wallet className="w-4 h-4 text-primary" />
              {t("Payment requests")}
              {payments.length > 0 && (
                <span className="text-xs bg-primary text-white px-2 py-0.5 rounded-full font-medium">{payments.length}{" "}{t("pending")}</span>
              )}
            </span>
            {paymentsOpen ? <ChevronUp className="w-4 h-4 text-gray-400 dark:text-gray-500 dark:text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400 dark:text-gray-500 dark:text-gray-400" />}
          </button>

          {paymentsOpen && (
            <div className="px-4 pb-4 space-y-3">
              {paymentsError && (
                <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-lg p-3">{paymentsError}</div>
              )}
              {paymentsLoading ? (
                <div className="h-16 bg-gray-100 dark:bg-gray-900 rounded-lg animate-pulse" />
              ) : payments.length === 0 && !paymentsError ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 dark:text-gray-400 py-2">{t("No pending payment submissions right now.")}</p>
              ) : (
                payments.map((p) => (
                  <div key={p.id} className="border border-gray-100 dark:border-gray-800 rounded-lg p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">#{p.orderNumber}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 truncate">
                          {p.itemCount > 0 ? `${p.itemSummary.join(', ')}${p.itemCount > p.itemSummary.length ? '…' : ''}` : 'Items on order'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-primary">৳{p.amount?.toLocaleString()}</p>
                        <p className="text-[10px] text-gray-400 dark:text-gray-500 dark:text-gray-400">of ৳{p.orderTotal?.toLocaleString()}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800">
                        {/* humanize snake_case ('mobile_banking' → 'Mobile Banking'); CSS capitalize can't split on '_' */}
                        {p.method.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')}{p.brand ? ` · ${p.brand}` : ''}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-800 font-mono">{p.transactionId || '--'}</span>
                      {p.submittedAt && (
                        <span className="text-gray-400 dark:text-gray-500 dark:text-gray-400 flex items-center gap-1">
                          <Hourglass className="w-3 h-3" /> {format(new Date(p.submittedAt), 'MMM dd, HH:mm')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={verifyNotes[p.id] || ''}
                        onChange={(e) => setVerifyNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        placeholder={t("Verification note (optional)")}
                        className="flex-1 min-h-11 px-3 bg-white dark:bg-gray-900 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#C8102E] focus:border-transparent"
                        maxLength={500}
                      />
                      <div className="grid grid-cols-2 gap-2 sm:w-56">
                        <button
                          disabled={verifyingId === p.id}
                          onClick={() => void verifyPayment(p.id, 'reject')}
                          className="min-h-11 py-2 px-3 bg-white dark:bg-gray-900 border border-red-300 text-red-700 text-xs font-medium rounded-lg disabled:opacity-50 flex items-center justify-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />{" "}{t("Reject")}
                        </button>
                        <button
                          disabled={verifyingId === p.id}
                          onClick={() => void verifyPayment(p.id, 'verify')}
                          className="min-h-11 py-2 px-3 bg-emerald-600 text-white text-xs font-medium rounded-lg disabled:opacity-50 flex items-center justify-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> {verifyingId === p.id ? 'Saving…' : 'Verify'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* ── Returns queue (Task 59-a) — real requests touching this supplier ── */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-100 dark:border-gray-800 overflow-hidden">
          <button
            onClick={() => setReturnsOpen((o) => !o)} aria-expanded={returnsOpen}
            className="min-h-11 w-full px-4 py-3 flex items-center justify-between text-left"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
              <Undo2 className="w-4 h-4 text-primary" />
              {t("Returns queue")}
              {(returnArchive.page?.total??returns.length)>0 && (
                <span aria-label={t('Matching return requests')} className="text-xs bg-primary text-white px-2 py-0.5 rounded-full font-medium">{returnArchive.page?.total??returns.length}</span>
              )}
            </span>
            {returnsOpen ? <ChevronUp className="w-4 h-4 text-gray-400 dark:text-gray-500 dark:text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400 dark:text-gray-500 dark:text-gray-400" />}
          </button>

          {returnsOpen && (
            <div className="px-4 pb-4 space-y-3">
              {returnArchive.owner&&<ReturnArchiveControls {...returnArchive}/>}
              {!returnArchive.owner&&<p className="text-sm text-muted-foreground">{t('Sign in as a supplier to view return requests.')}</p>}
              {returnsError && (
                <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-lg p-3">{returnsError}</div>
              )}
              {returnsLoading && returns.length===0 ? (
                <div className="h-16 bg-gray-100 dark:bg-gray-900 rounded-lg animate-pulse" />
              ) : returnArchive.owner && returns.length === 0 && !returnsError ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 dark:text-gray-400 py-2">{t("No matching return requests")}</p>
              ) : (
                <>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400">
                    The Zylod team reviews and resolves every return. Once a return is APPROVED, confirm receipt below when the returned goods physically reach your warehouse — only the inspected resellable portion restores sellable stock. Confirming receipt does not decide or pay a refund.
                  </p>
                  {returns.map((r) => (
                    <div key={r.id} data-return-id={r.id} className="border border-gray-100 dark:border-gray-800 rounded-lg p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{r.returnNumber}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500">Order #{r.orderNumber ?? '—'} · {r.shippingMethod}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium capitalize ${RETURN_STATUS_CHIP[r.status] || 'bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-300'}`}>
                            {t(r.status)}
                          </span>
                          <p className="text-xs font-bold text-primary mt-1">{formatSettlementBdt(r.requestedLineValueBDT)} <span className="font-normal text-muted-foreground">{language==='bn'?'অনুরোধকৃত পণ্যের মূল্য; ফেরত টাকার পরিমাণ নয়':'requested goods value; not a refund'}</span></p>
                          {r.recordedSupplierRefundFundingBDT!=null&&<p className="text-xs text-muted-foreground">{language==='bn'?'সরবরাহকারীর রেকর্ড করা ফেরত অর্থায়ন':'Recorded supplier refund funding'}: {formatSettlementBdt(r.recordedSupplierRefundFundingBDT)}</p>}
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        {(expandedReturnLines[r.id]?r.items:r.items.slice(0,3)).map((it) => (
                          <div key={it.id} className="bg-gray-50 dark:bg-gray-950 border border-gray-100 dark:border-gray-800 rounded-md px-2.5 py-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-medium text-gray-800 dark:text-gray-200 min-w-0 break-words">
                                {it.pickingIdentity?.productName??it.productName??t('Item')}
                                <SellerPickingLabel identity={it.pickingIdentity}/>
                              </p>
                              <span className="text-xs text-gray-600 dark:text-gray-400 text-right min-w-0 break-words">
                                {it.quantity}/{it.orderedQuantity ?? '?'} {recordedPurchaseBasisLabel(it.purchaseBasis??null) ?? t('Original purchasing unit not recorded')} · {formatSettlementBdt(it.estimatedItemValue)}
                              </span>
                            </div>
                            <p className="text-[11px] text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-0.5">{t("Reason:")}{" "}{it.reason}{it.comments ? ` — “${it.comments}”` : ''}</p>
                          </div>
                        ))}
                        {r.items.length>3&&<button type="button" className="min-h-11 w-full text-sm text-primary font-medium border rounded-md focus-visible:outline-2 focus-visible:outline-primary" aria-expanded={Boolean(expandedReturnLines[r.id])} onClick={()=>setExpandedReturnLines(old=>({...old,[r.id]:!old[r.id]}))}>{expandedReturnLines[r.id]?t('Show fewer return lines'):`${t('Show remaining return lines')} (${r.items.length-3})`}</button>}
                        <button type="button" className="min-h-11 w-full rounded-md border text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary" onClick={()=>navigate('return-claim-detail',{returnId:r.id})}>{t('Open return inspection')}</button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400">
                        <span className="flex items-center gap-1"><Calendar className="w-3 h-3" /> {format(new Date(r.createdAt), 'MMM dd, HH:mm')}</span>
                        <span>· full-request refund estimate {formatSettlementBdt(r.estimatedRefund)}</span>
                        {r.resolutionNote && <span className="text-gray-600 dark:text-gray-400 dark:text-gray-500">· note: {r.resolutionNote}</span>}
                      </div>

                      {/* Task 60-a — the physical half of the returns flow */}
                      {r.myReceipt ? (
                        <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 rounded-md px-2.5 py-2 flex items-start gap-2">
                          <PackageCheck className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{t("Goods received")}</p>
                            <ReturnReceiptFacts receipt={r.myReceipt} lines={r.items} />
                            <p className="text-[10px] text-emerald-700 mt-0.5">
                              {t("Confirmed")}{" "}{format(new Date(r.myReceipt.createdAt), 'MMM dd, HH:mm')}{r.myReceipt.note ? ` — “${r.myReceipt.note}”` : ''}
                            </p>
                          </div>
                        </div>
                      ) : (r.status === 'approved' || r.status === 'refunded') && (
                        <div className="space-y-2">
                          <button
                            onClick={() => setReceiptConfirmFor(receiptConfirmFor === r.id ? null : r.id)}
                            className="min-h-11 w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-md transition-colors"
                          >
                            {t("Confirm receipt of returned goods")}
                          </button>
                          {receiptConfirmFor === r.id && (
                            <div className="border border-emerald-200 bg-emerald-50/60 rounded-md p-2.5 space-y-2">
                              <p className="text-[11px] text-emerald-900">
                                Confirm ONLY when every returned item is physically back with you. Enter only the inspected resellable quantity; unsellable or damaged goods receive no stock increment. Location declarations must be reconciled separately.
                              </p>
                              {r.items.map(item =>
                                <ReturnRestockInput key={item.id}
                                  label={`${item.productName ?? t('Returned item')} · ${item.quantity} ${recordedPurchaseBasisLabel(item.purchaseBasis??null)??t('Original purchasing unit not recorded')} ${t('claimed return quantity')}; ${t('Inspected resellable quantity')}`}
                                  receivedQuantity={item.quantity} value={restockDraft[item.id] ?? ''}
                                  onChange={value => setRestockDraft(prev => ({...prev, [item.id]: value}))}
                                  disabled={confirmingReceiptId === r.id} />
                              )}
                              <input
                                type="text"
                                value={receiptNotes[r.id] || ''}
                                onChange={(e) => setReceiptNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                                aria-label={t("Inspection note (optional)")}
                                placeholder={t("Inspection note (optional)")}
                                maxLength={500}
                                className="w-full min-h-10 bg-white dark:bg-gray-900 border border-gray-300 rounded-md px-3 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              />
                              <div className="flex gap-2">
                                <button
                                  onClick={() => void confirmReceipt(r)}
                                  disabled={confirmingReceiptId === r.id || !inspectedRestockItems(r.items, restockDraft)}
                                  className="min-h-10 flex-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold rounded-md transition-colors"
                                >
                                  {confirmingReceiptId === r.id ? 'Confirming…' : 'Yes, goods received'}
                                </button>
                                <button
                                  onClick={() => setReceiptConfirmFor(null)}
                                  className="min-h-10 px-3 bg-white dark:bg-gray-900 border border-gray-300 text-gray-700 dark:text-gray-300 text-xs font-medium rounded-md hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-800 transition-colors"
                                >
                                  {t("Not yet")}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {returnArchive.page?.hasMore&&<button type="button" onClick={returnArchive.loadMore} disabled={returnArchive.loading||returnArchive.loadingMore} className="min-h-11 w-full rounded-lg border text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary">{t(returnArchive.loadingMore?'Loading…':'Load more return requests')}</button>}
                </>
              )}
            </div>
          )}
        </div>

        <form className="rounded-xl border bg-card p-3 space-y-2" onSubmit={event=>{event.preventDefault();const q=currentDraft.trim();if(q===currentOrderSearch)void fetchOrders(activeTab);else setAppliedOrderSearch(q)}}>
          <label htmlFor="seller-order-search" className="text-sm font-medium">{t('Search seller shipments')}</label>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[12rem]"><Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"/>
              <input id="seller-order-search" type="text" value={currentDraft} maxLength={200} onChange={e=>setSearchQuery(e.target.value)} placeholder={t('Order, shipment, tracking or buyer')} className="w-full min-h-11 pl-9 pr-3 border rounded-lg bg-background text-sm focus-visible:outline-2 focus-visible:outline-primary"/>
            </div>
            <button type="submit" className="min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium">{t('Search')}</button>
            {(currentDraft||currentOrderSearch)&&<button type="button" className="min-h-11 px-3 border rounded-lg text-sm" onClick={()=>{setSearchQuery('');if(currentOrderSearch)setAppliedOrderSearch('');else void fetchOrders(activeTab)}}>{t('Clear search')}</button>}
            <button type="button" disabled={loading||orderLoadingMore} className="min-h-11 px-3 border rounded-lg text-sm" onClick={()=>void fetchOrders(activeTab)}>{t('Refresh shipments')}</button>
          </div>
          {!loading&&<p className="text-xs text-muted-foreground" aria-live="polite">{t('Loaded matching shipments')}: {filtered.length}{orderPage?` / ${orderPage.total}`:''}</p>}
        </form>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg p-3">{error}</div>
        )}

        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="bg-white dark:bg-gray-900 p-4 rounded-xl shadow-sm border border-gray-100 dark:border-gray-800 animate-pulse">
                <div className="h-4 bg-gray-200 rounded w-1/3 mb-4"></div>
                <div className="h-20 bg-gray-100 dark:bg-gray-900 rounded mb-4"></div>
                <div className="h-8 bg-gray-200 rounded w-full"></div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400 dark:text-gray-500">
            <Package className="w-12 h-12 mx-auto text-gray-300 mb-3" />
            <p>{currentOrderSearch ? t('No matching shipments') : t('No orders for this status yet')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((order) => (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                key={order.id} data-seller-shipment-id={order.id}
                className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-100 dark:border-gray-800 overflow-hidden"
              >
                <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex justify-between items-start">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">#{order.orderNumber}</span>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${
                          STATUS_CHIP[order.status] || 'bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {t(order.status)}
                      </span>
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> {format(new Date(order.createdAt), 'MMM dd, yyyy HH:mm')}
                    </div>
                  </div>
                </div>

                <button type="button" className="w-full text-left p-4 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-[-2px]" onClick={() => navigate('seller-order-detail', { orderId: order.orderId, subOrderId:order.id })}>
                  <div className="flex items-start gap-3 mb-3">
                    <div className="w-16 h-16 bg-gray-100 dark:bg-gray-900 rounded-md flex-shrink-0 overflow-hidden">
                      {order.items?.[0]?.imageUrl && (
                        <img src={order.items[0].imageUrl} alt={order.items[0].name} className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">
                        {order.buyerCompanyName || order.buyerName}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">{order.items?.length ?? 0} {t('order line(s)')}</p>
                      <ul className="text-xs text-muted-foreground space-y-1 mt-1">
                        {order.items?.slice(0,2).map((item,i)=><li key={item.id??i} className="break-words">
                          {item.pickingIdentity?.productName??item.name} · {item.quantity} {recordedPurchaseBasisLabel(item.purchaseBasis)??t('Original purchasing unit not recorded')}
                          <SellerPickingLabel identity={item.pickingIdentity}/>
                        </li>)}
                        {(order.items?.length??0)>2&&<li>{t('More order lines in details')}</li>}
                      </ul>
                      <p className="text-primary font-semibold text-sm mt-1">
                        {formatSettlementBdt(order.totalAmount)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`px-2 py-1 rounded bg-gray-50 dark:bg-gray-950 border ${
                        order.paymentStatus === 'paid'
                          ? 'border-green-200 text-green-700'
                          : 'border-orange-200 text-orange-700'
                      }`}
                    >
                      {t("Payment:")}{" "}{t(order.paymentStatus)}
                    </span>
                  </div>
                </button>

                <div className="p-3 bg-gray-50 dark:bg-gray-950 border-t border-gray-100 dark:border-gray-800 grid grid-cols-2 gap-2">
                  {order.status === 'pending' && (
                    <>
                      <button
                        className="min-h-11 py-2 px-4 bg-white dark:bg-gray-900 border border-primary text-primary text-sm font-medium rounded-lg"
                        onClick={() => navigate('seller-order-cancellation', { orderId: order.orderId, subOrderId:order.id })}
                      >
                        {t("Cancellation help")}
                      </button>
                      <button
                        className="min-h-11 py-2 px-4 bg-primary text-white text-sm font-medium rounded-lg"
                        onClick={() => void acceptOrder(order.orderId,order.id)}
                      >
                        {t("Accept shipment")}
                      </button>
                    </>
                  )}
                  {(order.status === 'confirmed' || order.status === 'packed') && (
                    <button
                      className="col-span-2 min-h-11 py-2 px-4 bg-primary text-white text-sm font-medium rounded-lg"
                      onClick={() => navigate('seller-order-detail', { orderId: order.orderId, subOrderId:order.id })}
                    >
                      {t("Manage shipment")}
                    </button>
                  )}
                  {order.status !== 'pending' && order.status !== 'confirmed' && order.status !== 'packed' && (
                    <button
                      className="col-span-2 min-h-11 py-2 px-4 bg-white dark:bg-gray-900 border border-gray-300 text-gray-700 dark:text-gray-300 text-sm font-medium rounded-lg"
                      onClick={() => navigate('seller-order-detail', { orderId: order.orderId, subOrderId:order.id })}
                    >
                      {t("View Details")}
                    </button>
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        )}
        {orderMoreError&&<p role="alert" className="text-sm text-destructive">{orderMoreError}</p>}
        {orderPage?.hasMore&&orderPage.nextCursor&&<button type="button" className="min-h-11 w-full rounded-lg border bg-card text-sm font-medium" disabled={orderLoadingMore||loading} onClick={()=>void fetchOrders(activeTab,orderPage.nextCursor??undefined)}>{t(orderLoadingMore?'Loading…':'Load more shipments')}</button>}
      </div>
    </div>
  );
}

export default SellerOrderManagementPage;
