'use client';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigationStore } from '@/store/navigation-store';
import {useWebLocale} from '@/lib/web-locale'
import { useAuthStore } from '@/store/auth-store';
import { Button } from '@/components/ui/button';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {SupportThreadActions,supportMessageLabel,mergeSupportMessage,type SupportThreadState,type SupportThreadMessage} from '@/components/support/support-thread-actions'

/**
 * Task 76-b — the REAL seller support thread (the old file was a 22-line
 * stub with a fake input that submitted nothing). Loads the seller's thread
 * from GET /api/supplier/support/[id] (owner-scoped), renders the messages
 * with sender-role tags, and replies via POST (seller role). Admin replies
 * arrive here through the notification deep-link.
 */

interface ApiThread {
  id: string
  subject: string
  description: string
  category: string
  priority: string
  status: string
  createdAt: string
  messages: SupportThreadMessage[]
}

export function SellerTicketDetailPage({pageParams:explicit}:{pageParams?:Record<string,string>}){
  const store=useNavigationStore(s=>s.pageParams)
  const threadId=(explicit??store)?.id||''
  const owner=useAuthStore(s=>s.user?.userType==='supplier'?s.user.id:null)
  const token=useAuthStore(s=>s.token)
  return <SellerTicketContent key={String(owner)+':'+threadId} threadId={threadId} owner={owner} token={token}/>
}
function SellerTicketContent({threadId,owner,token}:{threadId:string;owner:string|null;token:string|null}){
  const {goBack,navigate}=useNavigationStore()
  const {t}=useWebLocale()
  const [thread,setThread]=useState<ApiThread|null>(null)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [needsAuth,setNeedsAuth]=useState(false)
  const sequence=useRef(0)
  const loadThread=useCallback(async(background=false)=>{
    const seq=++sequence.current
    if(!threadId){setLoading(false);setError('No ticket reference provided.');return}
    if(!background)setLoading(true)
    setError('');setNeedsAuth(false)
    try{
      const res=await fetch('/api/supplier/support/'+encodeURIComponent(threadId),{credentials:'include',headers:token?{'Authorization':'Bearer '+token}:{}})
      const json=await res.json().catch(()=>null)
      if(seq!==sequence.current)return
      if(res.status===401||res.status===403){setNeedsAuth(true);setThread(null);return}
      if(!res.ok||!json?.success||!json.data){setError(json?.error||'Could not load this support ticket.');if(!background)setThread(null);return}
      setThread(json.data)
    }catch{if(seq===sequence.current)setError('Could not load this support ticket. Refresh to retry.')}
    finally{if(seq===sequence.current)setLoading(false)}
  },[threadId,token])
  useEffect(()=>{void loadThread();return()=>{sequence.current++}},[loadThread])
  const recorded=(state:SupportThreadState,message?:SupportThreadMessage)=>{
    setThread(prev=>prev?{...prev,...state,messages:message?mergeSupportMessage(prev.messages,message):prev.messages}:prev)
    void loadThread(true)
  }

  const STATUS_STYLES: Record<string, string> = {
    open: 'bg-sky-50 text-sky-700 border-sky-200',
    in_progress: 'bg-amber-50 text-amber-700 border-amber-200',
    resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    closed: 'bg-slate-100 dark:bg-card text-slate-500 dark:text-neutral-400 border-slate-200 dark:border-neutral-800',
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex flex-col">
      <header className="bg-white dark:bg-gray-900 p-4 md:px-6 flex items-center justify-between border-b sticky top-0 z-20">
        <div className="flex items-center min-w-0">
          <button onClick={goBack} className="md:hidden flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-2xl leading-none active:scale-95 transition-transform text-slate-600 dark:text-neutral-400 dark:text-neutral-500 hover:text-slate-900 dark:text-neutral-100" aria-label="Go back">←</button>
          <h1 className="font-bold truncate">{thread?.subject ?? 'Ticket'}</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={()=>void loadThread(!!thread)} className="flex h-11 w-11 items-center justify-center rounded-md text-slate-400 dark:text-neutral-500 hover:text-slate-700 dark:text-neutral-300 transition-colors" aria-label={t("Refresh actual thread")}>
            <RefreshCw className="w-5 h-5" />
          </button>
          {thread && (
            <span className={`text-[10px] font-black uppercase px-2 py-1 rounded-full border ${STATUS_STYLES[thread.status] ?? STATUS_STYLES.open}`}>
              {t(thread.status.replace(/_/g,' '))}
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 p-4 space-y-3 md:p-6 md:max-w-3xl md:mx-auto md:w-full w-full overflow-y-auto">
        {loading ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-16 bg-gray-200 rounded-2xl" />
            <div className="h-12 bg-gray-200 rounded-2xl w-2/3" />
          </div>
        ) : needsAuth ? (
          <div className="bg-white dark:bg-gray-900 p-8 rounded-2xl text-center shadow-sm">
            <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700 dark:text-neutral-300">Sign in required</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 mt-1">Sign in with the seller account that opened this ticket.</p>
          </div>
        ) : error&&!thread ? (
          <div className="bg-white dark:bg-gray-900 p-8 rounded-2xl text-center shadow-sm">
            <AlertTriangle className="w-8 h-8 text-red-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700 dark:text-neutral-300">{error}</p>
            <Button variant="outline" onClick={()=>void loadThread()} className="mt-3 rounded-xl text-xs font-bold min-h-11">
              Retry
            </Button>
          </div>
        ) : thread ? (
          <>
            {error&&<p role="alert" className="text-sm text-destructive">{t(error)}</p>}
            <div className="bg-white dark:bg-gray-900 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800">
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="text-[9px] font-black uppercase text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                  You · opened {new Date(thread.createdAt).toLocaleDateString('en-GB')}
                </span>
                <span className="text-[9px] font-bold uppercase text-slate-400 dark:text-neutral-500 dark:text-neutral-400">· {thread.category.replace(/_/g, ' ')}</span>
              </div>
              <p className="text-xs text-muted-foreground break-all mb-2">{t('Ticket reference')}: <span className="font-mono">{thread.id}</span></p>
              <p className="text-xs text-slate-700 dark:text-neutral-300 whitespace-pre-wrap break-words">{thread.description}</p>
              <Button variant="outline" className="min-h-11 mt-3 w-full rounded-xl whitespace-normal" onClick={()=>navigate('seller-support')}>{t('Seller support tickets')}</Button>
            </div>
            {thread.messages.map((m) => {
              const isAdmin = m.senderRole === 'admin';
              return (
                <div key={m.id} data-support-message-id={m.id} className={`p-4 rounded-2xl border ${isAdmin ? 'bg-primary/5 border-primary/20' : 'bg-white dark:bg-gray-900 border-gray-100 dark:border-gray-800 shadow-sm'}`}>
                  <span className={`text-[9px] font-black uppercase ${isAdmin ? 'text-primary' : 'text-slate-400 dark:text-neutral-500'}`}>
                    {t(supportMessageLabel(m,owner,'seller'))} · {new Date(m.createdAt).toLocaleString('en-GB')}
                  </span>
                  <p className="text-xs text-slate-700 dark:text-neutral-300 mt-1 whitespace-pre-wrap break-words">{m.message}</p>
                </div>
              );
            })}
            {thread.messages.length===0&&<p className="text-sm text-muted-foreground">{t("No replies have been recorded on this ticket yet.")}</p>}
          </>
        ) : null}
      </main>

      {thread&&owner&&(
        <footer className="p-4 bg-white dark:bg-gray-900 border-t">
          <div className="md:max-w-3xl md:mx-auto w-full"><SupportThreadActions owner={owner} token={token} rail="seller" ticketId={thread.id} currentStatus={thread.status} canReply statusOptions={[]} onRecorded={recorded} onRefresh={()=>void loadThread(true)}/></div>
        </footer>
      )}
    </div>
  );
}
export default SellerTicketDetailPage;
