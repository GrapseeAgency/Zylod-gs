'use client'
import React,{useCallback,useEffect,useRef,useState,useLayoutEffect} from 'react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {PageLoader} from '@/components/ui/page-loader'
import {AccountGate} from '@/components/shared/account-gate'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'
import {ArrowLeft,ChevronRight,RefreshCw} from 'lucide-react'

type Rail='buyer'|'seller'
type Filters={ticketId:string;relatedOrderId:string;relatedShipmentId:string;status:string}
type Row={id:string;subject:string;status:string;category:string;priority:string;createdAt:string;relatedOrderId?:string|null;relatedShipmentId?:string|null;relatedOrderNumber?:string|null;messageCount?:number;_count?:{messages:number};supplier?:{companyName?:string|null}|null}
type Pagination={page:number;limit:number;total:number;totalPages:number;hasMore:boolean;nextCursor:string|null}
type Archive={key:string;rows:Row[];counts:Record<string,number>|null;pagination:Pagination|null;loading:boolean;loadingMore:boolean;error:string}
const empty=(key:string):Archive=>({key,rows:[],counts:null,pagination:null,loading:true,loadingMore:false,error:''})
const card='rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3'
const action='min-h-11 rounded-xl text-sm font-semibold whitespace-normal'
const field='w-full min-h-11 rounded-xl border border-input bg-background px-3 text-sm'
const initialFilters=(ticketId='',relatedOrderId='',relatedShipmentId=''):Filters=>({ticketId,relatedOrderId,relatedShipmentId,status:''})

export function SupportTicketArchive({rail}:{rail:Rail}){
  const {t,language}=useWebLocale(),{navigate,goBack,pageParams}=useNavigationStore()
  const {isAuthenticated,user}=useAuthStore()
  const isAdmin=user?.userType==='admin'
  const allowed=Boolean(isAuthenticated&&user?.id&&(rail==='seller'?(user?.userType==='supplier'||isAdmin):!isAdmin))
  const seedTicket=typeof pageParams.ticketId==='string'?pageParams.ticketId:''
  const seedOrder=typeof pageParams.relatedOrderId==='string'?pageParams.relatedOrderId:''
  const seedShipment=rail==='seller'&&typeof pageParams.relatedShipmentId==='string'?pageParams.relatedShipmentId:''
  const [draft,setDraft]=useState<Filters>(()=>initialFilters(seedTicket,seedOrder,seedShipment))
  const [filters,setFilters]=useState<Filters>(()=>initialFilters(seedTicket,seedOrder,seedShipment))
  useEffect(()=>{const next=initialFilters(seedTicket,seedOrder,seedShipment);setDraft(old=>old.ticketId===next.ticketId&&old.relatedOrderId===next.relatedOrderId&&old.relatedShipmentId===next.relatedShipmentId&&!old.status?old:next);setFilters(old=>old.ticketId===next.ticketId&&old.relatedOrderId===next.relatedOrderId&&old.relatedShipmentId===next.relatedShipmentId&&!old.status?old:next)},[seedTicket,seedOrder,seedShipment])
  const key=JSON.stringify([rail,user?.id,filters])
  const latest=useRef('');useLayoutEffect(()=>{latest.current=key;return()=>{if(latest.current===key)latest.current=''}},[key])
  const [archive,setArchive]=useState<Archive>(()=>empty(key))
  const seq=useRef(0),busy=useRef(false)
  const state=archive.key===key?archive:empty(key)
  const endpoint=rail==='seller'?'/api/supplier/support':'/api/support/tickets'
  const load=useCallback(async(append=false,pagination?:Pagination|null)=>{
    if(!allowed||(append&&busy.current))return
    const id=++seq.current
    busy.current=true
    if(append)setArchive(old=>({...old,loadingMore:true,error:''}))
    else setArchive(empty(key))
    try{
      const query=new URLSearchParams({limit:'30'})
      for(const name of ['ticketId','relatedOrderId','relatedShipmentId','status'] as const)if(filters[name]&&(name!=='relatedShipmentId'||rail==='seller'))query.set(name,filters[name])
      if(append&&pagination?.nextCursor)query.set('cursor',pagination.nextCursor)
      else query.set('page',String(append?(pagination?.page??1)+1:1))
      const r=await fetch(endpoint+'?'+query,{credentials:'include'})
      const j=await r.json().catch(()=>null)
      if(id!==seq.current||latest.current!==key)return
      if(!r.ok||!j?.success||!Array.isArray(j.data)||!j.pagination||!j.countsByStatus)throw Error(j?.error||'Could not load support ticket history.')
      setArchive(old=>{
        const previous=append&&old.key===key?old.rows:[],seen=new Set(previous.map(r=>r.id))
        const added=(j.data as Row[]).filter(row=>{if(!row?.id||seen.has(row.id))return false;seen.add(row.id);return true})
        return {key,rows:[...previous,...added],counts:j.countsByStatus,pagination:j.pagination,loading:false,loadingMore:false,error:''}
      })
    }catch(e){if(id===seq.current&&latest.current===key)setArchive(old=>({...old,key,loading:false,loadingMore:false,error:e instanceof Error?e.message:'Could not load support ticket history.'}))}
    finally{if(id===seq.current&&latest.current===key)busy.current=false}
  },[allowed,key,endpoint,rail,filters])
  useEffect(()=>{busy.current=false;void load();return()=>{seq.current++}},[load])
  const statuses=Object.entries(state.counts??{}).filter(([,n])=>typeof n==='number'&&Number.isFinite(n))
  const total=statuses.reduce((sum,[,n])=>sum+n,0)
  const options=Array.from(new Set([...statuses.map(([status])=>status),...(draft.status?[draft.status]:[])]))
  const dateLabel=(value:string)=>Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat(language==='bn'?'bn-BD':'en-GB',{day:'numeric',month:'short',year:'numeric'}).format(new Date(value)):t('Date not recorded')
  const apply=(e:React.FormEvent)=>{e.preventDefault();setFilters({ticketId:draft.ticketId.trim(),relatedOrderId:draft.relatedOrderId.trim(),relatedShipmentId:rail==='seller'?draft.relatedShipmentId.trim():'',status:draft.status})}
  if(rail==='buyer'&&isAuthenticated&&isAdmin)return <main className="max-w-xl mx-auto p-4 sm:p-8 min-h-[60vh] flex flex-col justify-center"><section className={card}><h1 className="font-bold text-lg">{t('Admin support registry')}</h1><p className="text-sm text-muted-foreground">{t('Use the existing admin support console to review buyer and seller threads.')}</p><Button className={'w-full '+action} onClick={()=>navigate('admin-support-tickets',{rail:'buyer',...(seedTicket?{ticketId:seedTicket}:{}),...(seedOrder?{relatedOrderId:seedOrder}:{})})}>{t('Open admin support console')}</Button></section></main>
  if(!allowed)return <AccountGate title={rail==='seller'?'Seller sign-in required':'Sign in to view your tickets'} message={rail==='seller'?'Support tickets are tied to your supplier account. Sign in with a supplier account to see and open tickets.':'Support ticket history is tied to the account that submitted the ticket.'}/>
  return <main className="w-full max-w-3xl mx-auto px-4 py-5 pb-24 sm:px-6 md:py-8 text-foreground space-y-4">
    <div className="flex gap-3 items-start">
      <Button variant="outline" size="icon" className="min-w-11 min-h-11 rounded-xl shrink-0" aria-label={t('Back')} onClick={goBack}><ArrowLeft aria-hidden="true" className="w-5 h-5"/></Button>
      <div className="min-w-0"><h1 className="text-xl sm:text-2xl font-black">{t(rail==='seller'?(isAdmin?'Seller support registry':'Seller support tickets'):'My support tickets')}</h1><p className="text-sm text-muted-foreground">{t(isAdmin?'Recorded seller tickets in the existing admin registry.':'Your actual recorded support requests and their current status.')}</p></div>
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      {!isAdmin&&<Button className={action} onClick={()=>navigate(rail==='seller'?'seller-create-ticket':'submit-ticket',rail==='buyer'&&filters.relatedOrderId?{orderId:filters.relatedOrderId}:rail==='seller'&&filters.relatedShipmentId?{shipmentId:filters.relatedShipmentId}:undefined)}>{t('Open support ticket')}</Button>}
      <Button variant="outline" className={action} onClick={()=>navigate('help-center')}>{t('Help Center')}</Button>
      {rail==='seller'&&!isAdmin&&<Button variant="outline" className={action+' sm:col-span-2'} onClick={()=>navigate('live-chat')}>{t('Open support chat')}</Button>}
    </div>
    {state.counts&&<section className={card}>
      <h2 className="font-bold">{t('All recorded ticket statuses')}</h2>
      <div className="grid gap-2 grid-cols-2 sm:grid-cols-3">
        <div className="rounded-xl border border-border p-3 bg-muted/40"><p className="text-xs text-muted-foreground">{t('Total recorded tickets')}</p><p className="text-xl font-bold tabular-nums">{total}</p></div>
        {statuses.map(([status,count])=><div key={status} className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground break-words capitalize">{t(status)}</p><p className="text-xl font-semibold tabular-nums">{count}</p></div>)}
      </div>
      <p className="text-xs text-muted-foreground">{t('Counts cover the full recorded ticket history before current filters.')}</p>
    </section>}
    <form className={card} onSubmit={apply}>
      <div className="flex gap-2 items-center justify-between flex-wrap"><h2 className="font-bold">{t('Filter ticket history')}</h2><Button type="button" variant="outline" className={action} onClick={()=>{const next=initialFilters();setDraft(next);setFilters(next)}}>{t('Reset filters')}</Button></div>
      <div className="space-y-1.5"><label htmlFor="support-search-ticket-id" className="text-sm font-semibold">{t('Exact ticket reference')}</label><Input id="support-search-ticket-id" value={draft.ticketId} onChange={e=>setDraft(old=>({...old,ticketId:e.target.value}))} className={field}/></div>
      <div className="space-y-1.5"><label htmlFor="support-search-order-id" className="text-sm font-semibold">{t('Exact attached order ID (optional)')}</label><Input id="support-search-order-id" value={draft.relatedOrderId} onChange={e=>setDraft(old=>({...old,relatedOrderId:e.target.value}))} className={field}/><p className="text-xs text-muted-foreground">{t('Enter the order ID to find existing linked tickets. This does not change your order or ticket.')}</p></div>
      {rail==='seller'&&<div className="space-y-1.5"><label htmlFor="support-search-shipment-id" className="text-sm font-semibold">{t('Exact related shipment reference')}</label><Input id="support-search-shipment-id" value={draft.relatedShipmentId} onChange={e=>setDraft(old=>({...old,relatedShipmentId:e.target.value}))} className={field}/></div>}
      <div className="space-y-1.5"><label htmlFor="support-ticket-status" className="text-sm font-semibold">{t('Ticket status')}</label><select id="support-ticket-status" value={draft.status} onChange={e=>setDraft(old=>({...old,status:e.target.value}))} className={field}>
        <option value="">{t('All statuses')}</option>{options.map(status=><option key={status} value={status}>{t(status)}</option>)}
      </select></div>
      <Button type="submit" className={'w-full '+action}>{t('Apply filters')}</Button>
    </form>
    <section className="space-y-3" aria-label={t('Matching support tickets')}>
      <div className="flex flex-wrap justify-between gap-2 items-center"><h2 className="font-bold">{t('Matching support tickets')}</h2><Button variant="outline" onClick={()=>void load()} className={action}><RefreshCw aria-hidden="true" className="w-4 h-4 mr-1"/>{t('Refresh tickets')}</Button></div>
      {state.pagination&&<p role="status" className="text-sm text-muted-foreground">{t('Loaded matching tickets')}: {state.rows.length} / {state.pagination.total}</p>}
      {state.loading&&<PageLoader className="min-h-[25vh]"/>}
      {state.error&&<div className="rounded-2xl border border-red-200 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-200 p-4 text-sm space-y-2 break-words" role="alert"><p>{t(state.error)}</p><Button variant="outline" onClick={()=>void load()} className={action}>{t('Refresh from start')}</Button></div>}
      {!state.loading&&!state.error&&!state.rows.length&&<section className={card}><p className="font-semibold">{t(total?'No tickets match these filters.':'No support tickets recorded.')}</p><p className="text-sm text-muted-foreground">{t(total?'Change or reset the exact filters to find other tickets.':'Open an actual support ticket if you have an issue to report.')}</p></section>}
      {state.rows.map(row=>{
        const messages=row.messageCount??row._count?.messages
        return <article key={row.id} data-support-ticket-row={row.id} className={card+' break-words'}>
          <div className="flex flex-wrap justify-between items-start gap-2"><div className="min-w-0"><h3 className="font-bold">{row.subject}</h3><p className="text-sm text-muted-foreground">{t(row.category.replace(/_/g,' '))} · {t(row.priority)}</p></div><span className="text-xs rounded-full bg-muted px-3 py-1 font-semibold capitalize">{t(row.status)}</span></div>
          {row.supplier?.companyName&&<p className="text-sm">{row.supplier.companyName}</p>}
          <div className="space-y-1 text-xs text-muted-foreground"><p>{t('Ticket reference')}: <span className="font-mono break-all text-foreground">{row.id}</span></p><p>{dateLabel(row.createdAt)}{typeof messages==='number'?' · '+t('Recorded messages')+': '+messages:''}</p>
            {row.relatedOrderId&&<p>{t('Related order reference')}: <span className="font-mono break-all">{row.relatedOrderId}</span></p>}
            {row.relatedOrderNumber&&<p>{t('Recorded order number')}: {row.relatedOrderNumber}</p>}
            {row.relatedShipmentId&&<p>{t('Related shipment reference')}: <span className="font-mono break-all">{row.relatedShipmentId}</span></p>}
          </div>
          <Button className={'w-full '+action} variant="outline" aria-label={t('View ticket')+' '+row.id} onClick={()=>isAdmin?navigate('admin-support-tickets',{rail,ticketId:row.id}):navigate(rail==='seller'?'seller-ticket-detail':'ticket-detail',{id:row.id})}>{t('View ticket')}<ChevronRight aria-hidden="true" className="w-4 h-4 ml-auto"/></Button>
        </article>
      })}
      {state.pagination?.hasMore&&<Button variant="outline" className={'w-full '+action} disabled={state.loadingMore} onClick={()=>void load(true,state.pagination)}>{t(state.loadingMore?'Loading more…':'Load more tickets')}</Button>}
    </section>
  </main>
}
