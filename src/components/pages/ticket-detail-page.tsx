'use client'

import {useState,useEffect,useRef,useCallback} from 'react'
import { useNavigationStore } from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {SupportThreadActions,supportMessageLabel,mergeSupportMessage,type SupportThreadState,type SupportThreadMessage} from '@/components/support/support-thread-actions'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ArrowLeft, Send, MessageSquare, Clock, CheckCircle2,
  AlertCircle, Star, ShieldCheck, User, RefreshCw
} from 'lucide-react'

interface TicketData {
  id: string
  category: string
  subject: string
  description: string
  priority: string
  status: string
  rating?: number
  ratingComment?: string
  relatedOrderId?: string
  createdAt: string
  updatedAt: string
  messages: SupportThreadMessage[]
}

export function TicketDetailPage(){
  const params=useNavigationStore(s=>s.pageParams)
  const ticketId=params.id||params.ticketId||''
  const owner=useAuthStore(s=>s.user?.userType==='buyer'?s.user.id:null)
  return <TicketDetailContent key={String(owner)+':'+ticketId} owner={owner} ticketId={ticketId}/>
}
function TicketDetailContent({owner,ticketId}:{owner:string|null;ticketId:string}){
  const {navigate,goBack}=useNavigationStore()
  const {t}=useWebLocale()
  const [ticket,setTicket]=useState<TicketData|null>(null)
  const [loading,setLoading]=useState(true)
  const [readError,setReadError]=useState('')
  const [rating,setRating]=useState(0)
  const [ratingComment,setRatingComment]=useState('')
  const [rated,setRated]=useState(false)
  const [rateBusy,setRateBusy]=useState(false)
  const [rateError,setRateError]=useState('')
  const sequence=useRef(0)
  const fetchTicket=useCallback(async(background=false)=>{
    const seq=++sequence.current
    if(!background)setLoading(true)
    setReadError('')
    if(!ticketId){setLoading(false);setReadError('No ticket reference provided.');return}
    try{
      const res=await fetch('/api/support/tickets/'+encodeURIComponent(ticketId),{credentials:'include'})
      const json=await res.json().catch(()=>null)
      if(seq!==sequence.current)return
      if(!res.ok||!json?.success||!json.data){setReadError(json?.error||'Could not load this support ticket.');if(!background)setTicket(null);return}
      setTicket(json.data);setRated(!!json.data.rating)
      if(json.data.rating)setRating(json.data.rating)
    }catch{if(seq===sequence.current)setReadError('Could not load this support ticket. Refresh to retry.')}
    finally{if(seq===sequence.current)setLoading(false)}
  },[ticketId])
  useEffect(()=>{void fetchTicket();return()=>{sequence.current++}},[fetchTicket])
  const recorded=(state:SupportThreadState,message?:SupportThreadMessage)=>{
    setTicket(prev=>prev?{...prev,...state,messages:message?mergeSupportMessage(prev.messages,message):prev.messages}:prev)
    void fetchTicket(true)
  }
  async function handleRateResolution(){
    if(!rating||!ticket||!owner||rateBusy)return
    setRateBusy(true);setRateError('')
    try{
      const res=await fetch('/api/support/tickets/'+encodeURIComponent(ticket.id)+'/rate',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({rating,ratingComment})})
      const j=await res.json().catch(()=>null)
      if(res.ok&&j?.success){await fetchTicket(true)}
      else setRateError(j?.error||'Could not record this rating.')
    }catch{setRateError('Could not verify the rating response. Refresh the actual ticket before trying again.')}
    finally{setRateBusy(false)}
  }

  const statusColor: Record<string, string> = {
    open: 'bg-primary/5 text-primary border-primary/30',
    in_progress: 'bg-yellow-50 text-yellow-700 border-yellow-200',
    waiting_buyer: 'bg-purple-50 text-purple-700 border-purple-200',
    resolved: 'bg-green-50 text-green-700 border-green-200',
    closed: 'bg-gray-100 dark:bg-gray-900 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-800',
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Top Header */}
      <div className="sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3.5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="md:hidden min-h-11 min-w-11 flex items-center justify-center rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition" aria-label={t("Go back")}>
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div>
            <h1 className="font-bold text-gray-900 dark:text-gray-100 text-xs sm:text-sm truncate max-w-xs md:max-w-none">
              Ticket #{ticketId.slice(-8).toUpperCase()}
            </h1>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 dark:text-gray-400">Official Support Record</p>
          </div>
        </div>

        <Button type="button" variant="outline" className="min-h-11" onClick={()=>void fetchTicket(!!ticket)} disabled={loading} aria-label={t('Refresh actual thread')}><RefreshCw className="h-4 w-4"/></Button>
      </div>

      <div className="flex-1 px-4 py-6 max-w-2xl mx-auto w-full space-y-4 pb-24 md:px-6 md:py-8 md:space-y-6 md:pb-10">
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-40 w-full rounded-2xl" />
          </div>
        ) : !ticket ? (
          <div className="text-center py-16 bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-100 dark:border-gray-800 space-y-3">
            <AlertCircle className="w-12 h-12 text-gray-300 mx-auto" />
            <p className="text-sm font-bold text-gray-800 dark:text-gray-200" role="alert">{t(readError||'Could not load this support ticket.')}</p>
            <Button variant="outline" className="min-h-11" onClick={()=>void fetchTicket()}>{t('Retry')}</Button>
            <button
              onClick={() => navigate('support-tickets')}
              className="px-4 py-2 bg-red-600 text-white text-xs font-semibold rounded-xl"
            >
              Back to support tickets
            </button>
          </div>
        ) : (
          <>
            {readError&&<p role="alert" className="text-sm text-destructive">{t(readError)}</p>}
            {/* Ticket Summary Card */}
            <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-gray-100 dark:border-gray-800 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border capitalize ${statusColor[ticket.status] || 'bg-gray-100 dark:bg-gray-900'}`}>
                  {t(ticket.status.replace(/_/g,' '))}
                </span>
                <span className="text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400">
                  {new Date(ticket.createdAt).toLocaleDateString()}
                </span>
              </div>

              <div>
                <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100 break-words">{ticket.subject}</h2>
                <p className="text-xs text-muted-foreground break-all">{t('Ticket reference')}: <span className="font-mono">{ticket.id}</span></p>
                <p className="text-xs text-gray-600 dark:text-gray-400 dark:text-gray-500 mt-1.5 leading-relaxed whitespace-pre-wrap break-words bg-slate-50 dark:bg-background p-3 rounded-xl border border-gray-100 dark:border-gray-800">
                  {ticket.description}
                </p>
              </div>

              <div className="flex flex-wrap gap-2 text-[11px] text-gray-500 dark:text-gray-400 dark:text-gray-500 pt-1">
                <span className="bg-gray-100 dark:bg-gray-900 px-2 py-0.5 rounded-md font-medium">Category: {ticket.category.replace('_', ' ')}</span>
                <span className="bg-gray-100 dark:bg-gray-900 px-2 py-0.5 rounded-md font-medium capitalize">Priority: {ticket.priority}</span>
                {ticket.relatedOrderId && (
                  <span className="bg-red-50 text-red-600 px-2 py-0.5 rounded-md font-semibold break-all max-w-full">
                    {t('Related order reference')}: {ticket.relatedOrderId}
                  </span>
                )}
              </div>
            </div>

            <Button className="min-h-11 w-full rounded-xl whitespace-normal" variant="outline" onClick={()=>navigate('support-tickets')}>{t('My support tickets')}</Button>

            {/* Conversation Thread */}
            <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-gray-100 dark:border-gray-800 shadow-sm space-y-4">
              <h3 className="text-xs font-bold text-gray-900 dark:text-gray-100 flex items-center gap-1.5 border-b border-gray-100 dark:border-gray-800 pb-2.5">
                <MessageSquare className="w-3.5 h-3.5 text-red-600" />
                Discussion Thread ({ticket.messages.length})
              </h3>

              <div className="space-y-3">
                {ticket.messages.length === 0 ? (
                  <p className="text-xs text-gray-400 dark:text-gray-500 dark:text-gray-400 text-center py-4">
                    {t("No replies have been recorded on this ticket yet.")}
                  </p>
                ) : (
                  ticket.messages.map((m) => {
                    const isAdmin=(m.senderType??m.senderRole)==='admin'
                    return (
                      <div
                        key={m.id} data-support-message-id={m.id}
                        className={`p-3.5 rounded-2xl text-xs space-y-1.5 ${
                          isAdmin
                            ? 'bg-red-50/70 border border-red-100 text-gray-900 dark:text-gray-100 ml-4'
                            : 'bg-slate-50 dark:bg-background border border-gray-100 dark:border-gray-800 text-gray-900 dark:text-gray-100 mr-4'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px]">
                          <span className={`font-bold flex items-center gap-1 ${isAdmin ? 'text-red-700' : 'text-gray-700 dark:text-gray-300'}`}>
                            {isAdmin ? <ShieldCheck className="w-3.5 h-3.5 text-red-600" /> : <User className="w-3.5 h-3.5" />}
                            {t(supportMessageLabel(m,owner,'buyer'))}
                          </span>
                          <span className="text-gray-400 dark:text-gray-500 dark:text-gray-400">
                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="leading-relaxed whitespace-pre-wrap break-words text-gray-800 dark:text-gray-200">{m.message}</p>
                      </div>
                    )
                  })
                )}
              </div>

              {owner&&<SupportThreadActions owner={owner} rail="buyer" ticketId={ticket.id} currentStatus={ticket.status} canReply={ticket.status!=='closed'} statusOptions={['closed']} onRecorded={recorded} onRefresh={()=>void fetchTicket(true)}/>}
            </div>

            {/* Satisfaction Rating (if resolved/closed) */}
            {owner&&(ticket.status==='resolved'||ticket.status==='closed')&&(
              <div className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-gray-100 dark:border-gray-800 shadow-sm text-center space-y-3">
                <p className="text-xs font-bold text-gray-900 dark:text-gray-100">How was your dispute & support experience?</p>
                {rated ? (
                  <div className="flex items-center justify-center gap-1.5 text-green-600 text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    Thank you for rating our resolution team!
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex justify-center gap-2">
                      {[1, 2, 3, 4, 5].map(star => (
                        <button
                          key={star}
                          type="button"
                          onClick={()=>{setRating(star);setRateError('')}}
                          aria-label={t('Rate support')+' '+star+' / 5'}
                          aria-pressed={rating===star}
                          className="min-h-11 min-w-11 flex items-center justify-center hover:scale-110 transition"
                        >
                          <Star className={`w-6 h-6 ${star <= rating ? 'text-yellow-400 fill-yellow-400' : 'text-gray-200'}`} />
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      aria-label={t("Optional resolution feedback")} placeholder={t("Optional resolution feedback")}
                      value={ratingComment}
                      onChange={e => setRatingComment(e.target.value)}
                      className="w-full border border-gray-200 dark:border-gray-800 rounded-xl px-3 py-2 text-xs"
                    />
                    {rateError&&<p role="alert" className="text-sm text-destructive">{t(rateError)}</p>}
                    <Button type="button" onClick={()=>void handleRateResolution()} disabled={!rating||rateBusy} className="min-h-11">{t(rateBusy?'Submitting…':'Submit Rating')}</Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default TicketDetailPage
