'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {SupportThreadActions,supportMessageLabel,supportThreadPath,mergeSupportMessage,type SupportThreadState,type SupportThreadMessage,type SupportRail} from '@/components/support/support-thread-actions'
import {
  ArrowLeft, RefreshCw, AlertTriangle, LifeBuoy, Send, CheckCircle2,
  XCircle, ChevronDown, ChevronUp, MessageSquare,
} from 'lucide-react'

/**
 * Task 75 — ADMIN SUPPORT THREADS: the responder half of the buyer support
 * ticket system. Until this page the buyer could create a thread, message
 * into the void, and rate an answer nobody could give. Admins now see EVERY
 * thread, reply into it (senderType 'admin' — the buyer gets a real
 * notification), and drive the status lifecycle (in_progress /
 * waiting_buyer / resolved / closed, assignedTo = the responding admin).
 */

interface ApiTicket {
  id: string
  category: string
  subject: string
  description: string
  priority: string
  status: string
  relatedOrderId: string | null
  rating: number | null
  createdAt: string
  updatedAt: string
  _count?: { messages: number }
  user?: { id: string; email: string; userType: string; buyerProfile?: { fullName: string | null } | null }
  /** Task 76: seller-thread mode — the filer is a supplier, not a user. */
  supplier?: { id: string; companyName: string; email: string } | null
  messageCount?: number
  lastMessage?: { message: string; createdAt: string; senderRole: string } | null
  resolvedAt?: string | null
}

const STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  waiting_buyer: 'Waiting on Buyer',
  resolved: 'Resolved',
  closed: 'Closed',
}

/** Task 76: the seller-thread lifecycle (sellerSupportTickets model). */
const SELLER_STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
}

const PRIORITY_STYLES: Record<string, string> = {
  low: 'bg-slate-100 dark:bg-card text-slate-600 dark:text-neutral-400 border-slate-200 dark:border-neutral-800',
  medium: 'bg-sky-50 text-sky-700 border-sky-200',
  high: 'bg-amber-50 text-amber-700 border-amber-200',
  urgent: 'bg-red-50 text-red-700 border-red-200',
}

export function AdminSupportTicketsPage() {
  const { goBack } = useNavigationStore()
  const {t:translate}=useWebLocale()
  const {token,user}=useAuthStore()
  const owner=user?.userType==='admin'?user.id:null

  const [tickets, setTickets] = useState<ApiTicket[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [needsAuth, setNeedsAuth] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'in_progress' | 'waiting_buyer' | 'resolved' | 'closed'>('all')
  // Task 76: buyer tickets vs seller tickets — one page, two registries.
  const [mode, setMode] = useState<'buyer' | 'seller'>('buyer')

  const [openId, setOpenId] = useState<string | null>(null)
  const listSequence=useRef(0)
  const loadTickets = useCallback(async (background = false) => {
    const seq=++listSequence.current
    setNeedsAuth(false)
    if (background) setRefreshing(true)
    else setLoading(true)
    if (!background) setError('')
    try {
      const headers: Record<string, string> = {}
      if (token) headers['Authorization'] = `Bearer ${token}`
      const endpoint = mode === 'buyer' ? '/api/support/tickets' : '/api/supplier/support'
      const res = await fetch(endpoint, { headers,credentials:'include' })
      if(seq!==listSequence.current)return
      if (res.status === 401||res.status===403) { setNeedsAuth(true); setTickets([]); return }
      const json = await res.json().catch(() => null)
      if(seq!==listSequence.current)return
      if (!res.ok || !json?.success) {
        setError(json?.error || `Failed to load tickets (HTTP ${res.status})`)
        if (!background) setTickets([])
        return
      }
      setTickets(Array.isArray(json.data) ? json.data : []);setError('')
    } catch {
      if(seq===listSequence.current&&!background)setError('Network error while loading support threads.')
    } finally {
      if(seq===listSequence.current){setLoading(false);setRefreshing(false)}
    }
  }, [token, mode])

  useEffect(()=>{void loadTickets();return()=>{listSequence.current++}},[loadTickets])

  const toggleThread=(id:string)=>setOpenId(previous=>previous===id?null:id)
  const recorded=(id:string,state:SupportThreadState)=>{
    setTickets(rows=>rows.map(row=>row.id===id?{...row,...state}:row))
    void loadTickets(true)
  }
  const filtered=statusFilter==='all'?tickets:tickets.filter(t=>t.status===statusFilter||t.id===openId)
  const count = (s: typeof statusFilter): number | null =>
    s === 'all' ? null : tickets.filter((t) => t.status === s).length

  return (
    <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100 pb-24 md:pb-8">
      <div className="max-w-5xl mx-auto px-4 py-4 md:px-6 md:py-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={goBack}
              className="h-10 w-10 rounded-xl border-slate-200 dark:border-neutral-800 dark:border-neutral-700"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <h1 className="text-lg md:text-xl font-black tracking-tight flex items-center gap-2">
                <LifeBuoy className="h-5 w-5 text-primary" /> Support Threads
              </h1>
              <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                Record replies and status decisions in the actual support conversation.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            onClick={() => loadTickets(true)}
            disabled={refreshing}
            className="min-h-11 px-3 rounded-xl text-xs font-bold gap-1.5 border-slate-200 dark:border-neutral-800 dark:border-neutral-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>

        {/* Task 76: buyer tickets vs seller tickets — two registries, one page. */}
        <div className="flex gap-2">
          {(['buyer', 'seller'] as const).map((m) => (
            <button
              key={m}
              onClick={() => { setMode(m); setOpenId(null); setStatusFilter('all') }}
              className={`min-h-11 px-5 rounded-xl text-xs font-black uppercase tracking-wide transition ${mode === m ? 'bg-primary text-white shadow-md' : 'bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 dark:border-neutral-700 text-slate-500 dark:text-neutral-400 hover:border-slate-300'}`}
            >
              {m === 'buyer' ? 'Buyer Threads' : 'Seller Threads'}
            </button>
          ))}
        </div>

        {needsAuth ? (
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-slate-200 dark:border-neutral-800 text-center text-sm font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
            Admin access required — sign in as an admin to respond to support threads.
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">{translate('Status counts for the displayed registry records.')}</p>
            {error&&tickets.length>0&&<p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'open', 'in_progress', 'waiting_buyer', 'resolved', 'closed'] as const).filter(s=>mode==='buyer'||s!=='waiting_buyer').map((s) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  className={`min-h-9 px-3 rounded-xl text-xs font-bold transition ${statusFilter === s ? 'bg-primary text-white shadow-md' : 'bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 dark:border-neutral-700 text-slate-600 dark:text-neutral-400 dark:text-neutral-300 hover:border-slate-300'}`}
                >
                  {s === 'all' ? 'All' : STATUS_LABELS[s]}
                  <span className={`ml-1 tabular-nums ${statusFilter === s ? 'text-white/80' : 'text-slate-400 dark:text-neutral-500'}`}>
                    {count(s) == null ? '' : count(s)}
                  </span>
                </button>
              ))}
            </div>

            {loading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-24 bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 animate-pulse" />
                ))}
              </div>
            ) : error&&tickets.length===0 ? (
              <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-slate-200 dark:border-neutral-800 text-center space-y-3">
                <AlertTriangle className="h-6 w-6 text-amber-500 mx-auto" />
                <p className="text-sm font-bold">{error}</p>
                <Button onClick={() => loadTickets()} variant="outline" className="rounded-xl text-xs font-bold">Retry</Button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="bg-white dark:bg-gray-900 rounded-3xl p-10 border border-slate-200 dark:border-neutral-800 text-center text-sm text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-medium">
                No support threads{statusFilter !== 'all' ? ` in "${STATUS_LABELS[statusFilter]}"` : ''} right now — honest zero.
              </div>
            ) : (
              <div className="space-y-3">
                {filtered.map((t) => {
                  const isOpen = openId === t.id
                  return (
                    <div key={t.id} className="bg-white dark:bg-gray-900 rounded-3xl border border-slate-200 dark:border-neutral-800 shadow-2xs overflow-hidden">
                      <button
                        type="button"
                        onClick={() => toggleThread(t.id)}
                        className="w-full text-left px-5 py-4 hover:bg-slate-50 dark:bg-background dark:hover:bg-card/50 transition"
                        aria-expanded={isOpen}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-black truncate">{t.subject}</span>
                              <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${PRIORITY_STYLES[t.priority] ?? PRIORITY_STYLES.medium}`}>
                                {t.priority}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                              {mode === 'buyer'
                                ? (t.user ? `${t.user.buyerProfile?.fullName || t.user.email} · ${t.user.email}` : 'Buyer')
                                : (t.supplier ? `${t.supplier.companyName} · ${t.supplier.email}` : 'Seller')}
                              {' · '}{t.category.replace(/_/g, ' ')}
                              {mode === 'buyer' && t.relatedOrderId ? ` · order ${t.relatedOrderId.slice(-8)}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[10px] font-black uppercase px-2 py-1 rounded-full bg-slate-100 dark:bg-card dark:bg-card text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
                              {(mode === 'buyer' ? STATUS_LABELS[t.status] : SELLER_STATUS_LABELS[t.status]) ?? t.status}
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                              <MessageSquare className="h-3 w-3" /> {t._count?.messages ?? t.messageCount ?? 0}
                            </span>
                            {isOpen ? <ChevronUp className="h-4 w-4 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" /> : <ChevronDown className="h-4 w-4 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />}
                          </div>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1.5 line-clamp-2">{t.description}</p>
                      </button>

                      {isOpen&&statusFilter!=='all'&&t.status!==statusFilter&&<p className="text-xs text-muted-foreground px-5 pb-2">Opened thread is now outside the selected status filter.</p>}
                      {isOpen&&(
                        <div className="border-t border-slate-100 dark:border-neutral-800 px-5 py-4 space-y-3 bg-slate-50/50 dark:bg-background/40">
                          <AdminSupportThread key={mode+':'+t.id} ticket={t} rail={mode} token={token} owner={owner} onRecorded={state=>recorded(t.id,state)}/>

                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function AdminSupportThread({ticket,rail,owner,token,onRecorded}:{ticket:ApiTicket;rail:SupportRail;owner:string|null;token:string|null;onRecorded:(state:SupportThreadState)=>void}){
  const {t}=useWebLocale()
  const [messages,setMessages]=useState<SupportThreadMessage[]>([])
  const [actualStatus,setActualStatus]=useState(ticket.status)
  const [hasRead,setHasRead]=useState(false)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const seq=useRef(0)
  const id=ticket.id
  const load=useCallback(async(background=false)=>{
    const request=++seq.current
    if(!background)setLoading(true)
    setError('')
    try{
      const res=await fetch(supportThreadPath(rail,id),{credentials:'include',headers:token?{'Authorization':'Bearer '+token}:{}})
      const j=await res.json().catch(()=>null)
      if(request!==seq.current)return
      if(!res.ok||!j?.success||!Array.isArray(j.data?.messages)){setError(j?.error||'Could not load this support ticket.');return}
      setMessages(j.data.messages);setActualStatus(j.data.status);setHasRead(true)
    }catch{if(request===seq.current)setError('Could not load this support ticket. Refresh to retry.')}
    finally{if(request===seq.current)setLoading(false)}
  },[rail,id,token])
  useEffect(()=>{void load();return()=>{seq.current++}},[load])
  const recorded=(state:SupportThreadState,message?:SupportThreadMessage)=>{
    setActualStatus(state.status)
    if(message)setMessages(prev=>mergeSupportMessage(prev,message))
    onRecorded(state);void load(true)
  }
  return <div className="space-y-3 min-w-0" data-admin-thread={id}>
    <p className="text-xs break-all text-muted-foreground">{t('Ticket reference')}: <span className="font-mono">{id}</span></p>
    {loading?<p role="status" className="text-sm text-muted-foreground">{t('Loading thread…')}</p>:<>
      {error&&<div role="alert" className="space-y-2 text-sm text-destructive"><p>{t(error)}</p><Button variant="outline" className="min-h-11" onClick={()=>void load()}>{t('Retry')}</Button></div>}
      <div className="space-y-2 max-h-80 overflow-y-auto">
        <div className="bg-background rounded-xl border p-3">
          <p className="text-xs text-muted-foreground">{t(rail==='buyer'?'Buyer opened the ticket':'Seller opened the ticket')}</p>
          <p className="text-sm whitespace-pre-wrap break-words">{ticket.description}</p>
        </div>
        {messages.map(m=><div data-support-message-id={m.id} key={m.id} className="rounded-xl border bg-background p-3">
          <p className="text-xs text-muted-foreground">{t(supportMessageLabel(m,owner,rail))} · {new Date(m.createdAt).toLocaleString()}</p>
          <p className="text-sm whitespace-pre-wrap break-words">{m.message}</p>
        </div>)}
      </div>
      <p className="text-sm font-medium">{t('Current recorded status')}: {t((rail==='buyer'?STATUS_LABELS:SELLER_STATUS_LABELS)[actualStatus]??actualStatus)}</p>
      {hasRead&&owner&&<SupportThreadActions owner={owner} rail={rail} token={token} ticketId={id} currentStatus={actualStatus} canReply statusOptions={rail==='buyer'?['in_progress','waiting_buyer','resolved','closed']:['in_progress','resolved','closed']} onRecorded={recorded} onRefresh={()=>void load(true)}/>}
      {ticket.rating!=null&&<p className="text-xs text-muted-foreground">{t('Buyer rated this thread')}: {ticket.rating}/5</p>}
    </>}
  </div>
}

export default AdminSupportTicketsPage
