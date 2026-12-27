'use client'

import React, { useState, useEffect, useCallback, useRef, useLayoutEffect } from 'react'
import { Button } from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import {useWebLocale} from '@/lib/web-locale'
import {SupportThreadActions,supportMessageLabel,type SupportThreadState,type SupportThreadMessage,type SupportRail} from '@/components/support/support-thread-actions'
import {useSupportConversation,SupportConversationWindow} from '@/components/support/use-support-conversation'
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
  relatedShipmentId?:string|null
  relatedOrderNumber?:string|null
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

type StatusFilter='all'|'open'|'in_progress'|'waiting_buyer'|'resolved'|'closed'
type ReferenceFilters={ticketId:string;relatedOrderId:string;relatedShipmentId:string}
type Pagination={page:number;limit:number;total:number;totalPages:number;hasMore:boolean;nextCursor:string|null}
type Archive={key:string;rows:ApiTicket[];counts:Record<string,number>|null;pagination:Pagination|null;loading:boolean;loadingMore:boolean;refreshing:boolean;error:string;needsAuth:boolean}
const blankReferences=():ReferenceFilters=>({ticketId:'',relatedOrderId:'',relatedShipmentId:''})
const blankArchive=(key:string):Archive=>({key,rows:[],counts:null,pagination:null,loading:true,loadingMore:false,refreshing:false,error:'',needsAuth:false})
const endpointFor=(mode:SupportRail)=>mode==='buyer'?'/api/support/tickets':'/api/supplier/support'
const filterQuery=(mode:SupportRail,status:StatusFilter,filters:ReferenceFilters,limit=30)=>{
  const query=new URLSearchParams({limit:String(limit)})
  if(status!=='all')query.set('status',status)
  if(filters.ticketId)query.set('ticketId',filters.ticketId)
  if(filters.relatedOrderId)query.set('relatedOrderId',filters.relatedOrderId)
  if(mode==='seller'&&filters.relatedShipmentId)query.set('relatedShipmentId',filters.relatedShipmentId)
  return query
}
const matches=(row:ApiTicket,mode:SupportRail,status:StatusFilter,filters:ReferenceFilters)=>(status==='all'||row.status===status)&&(!filters.ticketId||row.id===filters.ticketId)&&(!filters.relatedOrderId||row.relatedOrderId===filters.relatedOrderId)&&(mode==='buyer'||!filters.relatedShipmentId||row.relatedShipmentId===filters.relatedShipmentId)
const mergeTickets=(previous:ApiTicket[],next:ApiTicket[])=>{
  const rows=new Map(previous.map(row=>[row.id,row]))
  for(const row of next)rows.set(row.id,row)
  return [...rows.values()].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||(a.id<b.id?1:a.id>b.id?-1:0))
}
export function AdminSupportTicketsPage(){
  const {token,user}=useAuthStore()
  const params=useNavigationStore(s=>s.pageParams)
  const owner=user?.userType==='admin'?user.id:null
  const mode:SupportRail=params.rail==='seller'?'seller':'buyer'
  const seed={ticketId:params.ticketId??'',relatedOrderId:params.relatedOrderId??'',relatedShipmentId:mode==='seller'?params.relatedShipmentId??'':''}
  return <AdminSupportRegistry key={JSON.stringify([owner,mode,seed])} owner={owner} token={token} seedMode={mode} seed={seed}/>
}
function AdminSupportRegistry({owner,token,seedMode,seed}:{owner:string|null;token:string|null;seedMode:SupportRail;seed:ReferenceFilters}){
  const {goBack}=useNavigationStore()
  const {t:translate}=useWebLocale()
  const [mode,setMode]=useState<SupportRail>(seedMode)
  const [statusFilter,setStatusFilter]=useState<StatusFilter>('all')
  const [draft,setDraft]=useState<ReferenceFilters>(seed)
  const [filters,setFilters]=useState<ReferenceFilters>(seed)
  const [openTicket,setOpenTicket]=useState<ApiTicket|null>(null)
  const openId=openTicket?.id??null
  const key=JSON.stringify([owner,mode,statusFilter,filters])
  const [archive,setArchive]=useState<Archive>(()=>blankArchive(key))
  const state=archive.key===key?archive:blankArchive(key)
  const active=useRef('')
  const listSequence=useRef(0),metaSequence=useRef(0),busy=useRef(false)
  useLayoutEffect(()=>{active.current=key;return()=>{if(active.current===key)active.current=''}},[key])
  const getHeaders=useCallback(():Record<string,string>=>token?{'Authorization':'Bearer '+token}:{},[token])
  const loadTickets=useCallback(async(kind:'reset'|'more'|'refresh'='reset',after?:Pagination|null)=>{
    if(!owner||(kind==='more'&&(busy.current||!after?.hasMore||!after.nextCursor)))return
    const seq=++listSequence.current
    metaSequence.current++
    busy.current=true
    if(kind==='reset')setArchive(blankArchive(key))
    else setArchive(old=>({...old,loadingMore:kind==='more',refreshing:kind==='refresh',error:''}))
    try{
      const query=filterQuery(mode,statusFilter,filters)
      if(kind==='more'&&after?.nextCursor)query.set('cursor',after.nextCursor)
      const res=await fetch(endpointFor(mode)+'?'+query,{credentials:'include',headers:getHeaders()})
      const j=await res.json().catch(()=>null)
      if(seq!==listSequence.current||active.current!==key)return
      if(res.status===401||res.status===403){setArchive({...blankArchive(key),loading:false,needsAuth:true});return}
      if(!res.ok||!j?.success||!Array.isArray(j.data)||!j.pagination||!j.countsByStatus)throw Error(j?.error||'Could not load support ticket history.')
      const next=j.data as ApiTicket[]
      setArchive(old=>({key,rows:kind==='more'&&old.key===key?mergeTickets(old.rows,next):next,counts:j.countsByStatus,pagination:j.pagination,loading:false,loadingMore:false,refreshing:false,error:'',needsAuth:false}))
      setOpenTicket(old=>old?(next.find(row=>row.id===old.id)??old):null)
    }catch(e){if(seq===listSequence.current&&active.current===key)setArchive(old=>({...old,key,loading:false,loadingMore:false,refreshing:false,error:e instanceof Error?e.message:'Could not load support ticket history.'}))}
    finally{if(seq===listSequence.current&&active.current===key)busy.current=false}
  },[owner,mode,statusFilter,filters,key,getHeaders])
  useEffect(()=>{busy.current=false;void loadTickets();return()=>{listSequence.current++;metaSequence.current++}},[loadTickets])
  const changeMode=(next:SupportRail)=>{
    if(next===mode)return
    setMode(next);setStatusFilter('all');setOpenTicket(null)
    setDraft(blankReferences());setFilters(blankReferences())
  }
  const applyReferences=(event:React.FormEvent)=>{
    event.preventDefault()
    setOpenTicket(null)
    setFilters({ticketId:draft.ticketId.trim(),relatedOrderId:draft.relatedOrderId.trim(),relatedShipmentId:mode==='seller'?draft.relatedShipmentId.trim():''})
  }
  const changeStatus=(status:StatusFilter)=>{setOpenTicket(null);setStatusFilter(status)}
  const select=(row:ApiTicket)=>setOpenTicket(old=>old?.id===row.id?null:row)
  async function recorded(id:string,actual:SupportThreadState){
    if(active.current!==key)return
    const update=(r:ApiTicket):ApiTicket=>({...r,...actual})
    setOpenTicket(old=>old?.id===id?update(old):old)
    setArchive(old=>({...old,rows:old.rows.map(row=>row.id===id?update(row):row).filter(row=>matches(row,mode,statusFilter,filters))}))
    const seq=++metaSequence.current
    try{
      const exactQuery=new URLSearchParams({limit:'1',ticketId:id})
      const summaryQuery=filterQuery(mode,statusFilter,filters,1)
      const [exact,summary]=await Promise.all([fetch(endpointFor(mode)+'?'+exactQuery,{credentials:'include',headers:getHeaders()}),fetch(endpointFor(mode)+'?'+summaryQuery,{credentials:'include',headers:getHeaders()})])
      const [a,b]=await Promise.all([exact.json().catch(()=>null),summary.json().catch(()=>null)])
      if(seq!==metaSequence.current||active.current!==key)return
      const row=exact.ok&&a?.success&&Array.isArray(a.data)?a.data.find((x:ApiTicket)=>x.id===id):null
      if(row)setOpenTicket(old=>old?.id===id?row:old)
      setArchive(old=>{
        if(old.key!==key)return old
        const rows=old.rows.filter(x=>x.id!==id)
        const nextRows=row&&matches(row,mode,statusFilter,filters)&&old.rows.some(x=>x.id===id)?mergeTickets(rows,[row]):row?rows:old.rows
        const exactMeta=summary.ok&&b?.success&&b.pagination&&b.countsByStatus
        return {...old,rows:nextRows,counts:exactMeta?b.countsByStatus:old.counts,pagination:exactMeta&&old.pagination?{...old.pagination,total:b.pagination.total,totalPages:b.pagination.totalPages}:old.pagination,error:exactMeta&&row?'':'Could not refresh the actual registry summary. Refresh to retry.'}
      })
    }catch{if(seq===metaSequence.current&&active.current===key)setArchive(old=>({...old,error:'Could not refresh the actual registry summary. Refresh to retry.'}))}
  }
  const {rows,counts,pagination,loading,loadingMore,refreshing,error,needsAuth}=state
  const pinned=openTicket&&!rows.some(row=>row.id===openTicket.id)?openTicket:null
  const filtered=pinned?[pinned,...rows]:rows
  const count=(status:StatusFilter)=>counts?(status==='all'?Object.values(counts).reduce((total,n)=>total+n,0):counts[status]??0):null

  return (
    <div className="min-h-screen bg-background text-slate-900 dark:text-neutral-100 pb-24 md:pb-8">
      <div className="max-w-5xl mx-auto px-4 py-4 md:px-6 md:py-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="icon"
              onClick={goBack}
              className="h-11 w-11 rounded-xl border-slate-200 dark:border-neutral-800 dark:border-neutral-700"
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
            onClick={()=>void loadTickets('refresh')}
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
              onClick={()=>changeMode(m)} aria-pressed={mode===m}
              className={`min-h-11 px-5 rounded-xl text-xs font-black uppercase tracking-wide transition ${mode === m ? 'bg-primary text-white shadow-md' : 'bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 dark:border-neutral-700 text-slate-500 dark:text-neutral-400 hover:border-slate-300'}`}
            >
              {m === 'buyer' ? 'Buyer Threads' : 'Seller Threads'}
            </button>
          ))}
        </div>

        {(!owner||needsAuth) ? (
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-slate-200 dark:border-neutral-800 text-center text-sm font-bold text-slate-500 dark:text-neutral-400 dark:text-neutral-500">
            Admin access required — sign in as an admin to respond to support threads.
          </div>
        ) : (
          <>
            <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
              <p className="text-sm font-semibold">{translate('Find actual support tickets')}</p>
              <form className="grid gap-3 sm:grid-cols-2" onSubmit={applyReferences}>
                <div><label className="text-xs font-medium" htmlFor="admin-support-exact-id">{translate('Exact ticket reference')}</label><Input id="admin-support-exact-id" value={draft.ticketId} onChange={e=>setDraft(old=>({...old,ticketId:e.target.value}))} className="min-h-11 mt-1"/></div>
                <div><label className="text-xs font-medium" htmlFor="admin-support-order-id">{translate('Exact related order reference')}</label><Input id="admin-support-order-id" value={draft.relatedOrderId} onChange={e=>setDraft(old=>({...old,relatedOrderId:e.target.value}))} className="min-h-11 mt-1"/></div>
                {mode==='seller'&&<div className="sm:col-span-2"><label className="text-xs font-medium" htmlFor="admin-support-shipment-id">{translate('Exact related shipment reference')}</label><Input id="admin-support-shipment-id" value={draft.relatedShipmentId} onChange={e=>setDraft(old=>({...old,relatedShipmentId:e.target.value}))} className="min-h-11 mt-1"/></div>}
                <div className="sm:col-span-2 flex flex-wrap gap-2"><Button type="submit" className="min-h-11">{translate('View matching tickets')}</Button><Button type="button" variant="outline" className="min-h-11" onClick={()=>{setDraft(blankReferences());setFilters(blankReferences());setOpenTicket(null)}}>{translate('Reset filters')}</Button></div>
              </form>
            </section>
            <p className="text-xs text-muted-foreground">{translate('Counts cover the full recorded ticket history before current filters.')}</p>
            {error&&rows.length>0&&<p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'open', 'in_progress', 'waiting_buyer', 'resolved', 'closed'] as const).filter(s=>mode==='buyer'||s!=='waiting_buyer').map((s) => (
                <button
                  key={s}
                  onClick={()=>changeStatus(s)} aria-pressed={statusFilter===s}
                  className={`min-h-11 px-3 rounded-xl text-xs font-bold transition ${statusFilter === s ? 'bg-primary text-white shadow-md' : 'bg-white dark:bg-gray-900 border border-slate-200 dark:border-neutral-800 dark:border-neutral-700 text-slate-600 dark:text-neutral-400 dark:text-neutral-300 hover:border-slate-300'}`}
                >
                  {s === 'all' ? 'All' : STATUS_LABELS[s]}
                  <span className={`ml-1 tabular-nums ${statusFilter === s ? 'text-white/80' : 'text-slate-400 dark:text-neutral-500'}`}>
                    {count(s) == null ? '' : count(s)}
                  </span>
                </button>
              ))}
            </div>

            {pagination&&<p className="text-sm text-muted-foreground" role="status" data-admin-archive-loaded={rows.length} data-admin-archive-total={pagination.total}>{translate('Showing recorded tickets')}: {rows.length} / {pagination.total}</p>}
            {loading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-24 bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 animate-pulse" />
                ))}
              </div>
            ) : error&&rows.length===0&&!pinned ? (
              <div className="bg-white dark:bg-gray-900 rounded-3xl p-8 border border-slate-200 dark:border-neutral-800 text-center space-y-3">
                <AlertTriangle className="h-6 w-6 text-amber-500 mx-auto" />
                <p className="text-sm font-bold">{error}</p>
                <Button onClick={()=>void loadTickets('reset')} variant="outline" className="rounded-xl text-xs font-bold">Retry</Button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="bg-white dark:bg-gray-900 rounded-3xl p-10 border border-slate-200 dark:border-neutral-800 text-center text-sm text-slate-400 dark:text-neutral-500 dark:text-neutral-400 font-medium">
                {translate("No recorded tickets match current filters.")}
              </div>
            ) : (
              <div className="space-y-3">
                {filtered.map((t) => {
                  const isOpen = openId === t.id
                  return (
                    <div key={t.id} data-admin-ticket-id={t.id} className="bg-white dark:bg-gray-900 rounded-3xl border border-slate-200 dark:border-neutral-800 shadow-2xs overflow-hidden">
                      <button
                        type="button"
                        onClick={()=>select(t)}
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
                              {t.relatedOrderNumber ? ` · ${t.relatedOrderNumber}` : ''}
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
                        <p className="text-xs text-muted-foreground mt-1 break-all">{translate('Ticket reference')}: {t.id}</p>
                        {t.relatedOrderId&&<p className="text-xs text-muted-foreground break-all">{translate('Related order reference')}: {t.relatedOrderId}</p>}
                        {t.relatedShipmentId&&<p className="text-xs text-muted-foreground break-all">{translate('Related shipment reference')}: {t.relatedShipmentId}</p>}
                        <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1.5 line-clamp-2 break-words">{t.description}</p>
                      </button>

                      {isOpen&&pinned?.id===t.id&&<p className="text-xs text-muted-foreground px-5 pb-2">{translate("Opened thread is outside the current loaded selection.")}</p>}
                      {isOpen&&(
                        <div className="border-t border-slate-100 dark:border-neutral-800 px-5 py-4 space-y-3 bg-slate-50/50 dark:bg-background/40">
                          <AdminSupportThread key={mode+':'+t.id} ticket={t} rail={mode} token={token} owner={owner} onRecorded={state=>void recorded(t.id,state)}/>

                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {pagination?.hasMore&&<Button type="button" variant="outline" className="min-h-11 w-full" disabled={loadingMore||refreshing} onClick={()=>void loadTickets('more',pagination)}>{translate(loadingMore?'Loading more tickets…':'Load more tickets')}</Button>}
          </>
        )}
      </div>
    </div>
  )
}

function AdminSupportThread({ticket,rail,owner,token,onRecorded}:{ticket:ApiTicket;rail:SupportRail;owner:string|null;token:string|null;onRecorded:(state:SupportThreadState)=>void}){
  const {t}=useWebLocale()
  const id=ticket.id
  const conversation=useSupportConversation<ApiTicket&{messages:SupportThreadMessage[];messageCount?:number}>(rail,id,token)
  const {data,loading,error}=conversation
  const messages=data?.messages??[]
  const actualStatus=data?.status??ticket.status
  const recorded=(state:SupportThreadState,message?:SupportThreadMessage)=>{
    conversation.recorded(state,message);onRecorded(state)
  }
  return <div className="space-y-3 min-w-0" data-admin-thread={id}>
    <p className="text-xs break-all text-muted-foreground">{t('Ticket reference')}: <span className="font-mono">{id}</span></p>
    {loading?<p role="status" className="text-sm text-muted-foreground">{t('Loading thread…')}</p>:<>
      {error&&<div role="alert" className="space-y-2 text-sm text-destructive"><p>{t(error)}</p><Button variant="outline" className="min-h-11" onClick={()=>void conversation.retry()}>{t('Retry')}</Button></div>}
      {data&&<SupportConversationWindow loaded={messages.length} total={data.messageCount} hasMore={!!conversation.cursor?.hasMore} loadingOlder={conversation.loadingOlder} notice={conversation.notice} onOlder={()=>void conversation.loadOlder()}/>}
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
      {data&&owner&&<SupportThreadActions owner={owner} rail={rail} token={token} ticketId={id} currentStatus={actualStatus} canReply statusOptions={rail==='buyer'?['in_progress','waiting_buyer','resolved','closed']:['in_progress','resolved','closed']} onRecorded={recorded} onRefresh={()=>void conversation.refresh()}/>}
      {ticket.rating!=null&&<p className="text-xs text-muted-foreground">{t('Buyer rated this thread')}: {ticket.rating}/5</p>}
    </>}
  </div>
}

export default AdminSupportTicketsPage
