'use client'

import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {Button} from '@/components/ui/button'
import {Send,RefreshCw} from 'lucide-react'

export type SupportRail='buyer'|'seller'
export type SupportThreadMessage={id:string;senderId:string;senderType?:string;senderRole?:string;message:string;createdAt:string}
export type SupportThreadState={status:string;updatedAt?:string;resolvedAt?:string|null}
type ReplyIntent={key:string;message:string}
type StatusIntent={key:string;status:string}
type ThreadDraft={text:string;reply:ReplyIntent|null;status:StatusIntent|null}
type Entry={scope:string;draft:ThreadDraft;storageError:boolean;unreadable:boolean}
type ReplyReceipt={kind:'reply';id:string;ticketId:string;status:string;createdAt:string;replayed:boolean;state:SupportThreadState}
type StatusReceipt={kind:'status';ticketId:string;fromStatus:string;status:string;changed:boolean;updatedAt:string;resolvedAt?:string|null;replayed:boolean;state:SupportThreadState}
type Receipt=ReplyReceipt|StatusReceipt
const blank=():ThreadDraft=>({text:'',reply:null,status:null})
const initial=():Entry=>({scope:'',draft:blank(),storageError:false,unreadable:false})
const validKey=(key:unknown):key is string=>typeof key==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(key)
const actualStatus=(status:unknown):status is string=>typeof status==='string'&&['open','in_progress','waiting_buyer','resolved','closed'].includes(status)
const validTime=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))
const validId=(v:unknown):v is string=>typeof v==='string'&&v.length>0
const label=(s:string)=>({open:'Open',in_progress:'In Progress',waiting_buyer:'Waiting on Buyer',resolved:'Resolved',closed:'Closed'} as Record<string,string>)[s]??s
export const supportThreadPath=(rail:SupportRail,id:string)=>(rail==='buyer'?'/api/support/tickets/':'/api/supplier/support/')+encodeURIComponent(id)
export const supportMessageLabel=(m:SupportThreadMessage,actorId:string|null|undefined,rail:SupportRail)=>{
  const identity=m.senderType??m.senderRole
  if(identity==='admin')return 'Zylod Support'
  if(identity==='system')return 'System message'
  if(m.senderId===actorId)return 'You'
  return rail==='seller'?'Seller':'Buyer'
}
export function mergeSupportMessage<T extends SupportThreadMessage>(rows:T[],message:T):T[]{
  return rows.some(row=>row.id===message.id)?rows.map(row=>row.id===message.id?message:row):[...rows,message]
}

function useThreadDraft(owner:string|null|undefined,rail:SupportRail,ticketId:string){
  const scope=owner&&ticketId?'zylod-support-thread-v1:'+encodeURIComponent(owner)+':'+rail+':'+encodeURIComponent(ticketId):''
  const active=useRef('')
  const entry=useRef<Entry>(initial())
  const [view,setView]=useState<Entry>(initial)
  useLayoutEffect(()=>{active.current=scope;return()=>{if(active.current===scope)active.current=''}},[scope])
  useEffect(()=>{
    let draft=blank(),storageError=false,unreadable=false,raw:string|null=null
    if(scope){
      try{raw=sessionStorage.getItem(scope)}catch{storageError=true}
      if(raw){
        try{
          const d=JSON.parse(raw)
          if(typeof d?.text!=='string'||!(d.reply===null||(validKey(d.reply?.key)&&typeof d.reply?.message==='string'&&d.reply.message.trim()===d.reply.message&&!!d.reply.message))||!(d.status===null||(validKey(d.status?.key)&&actualStatus(d.status?.status))))throw Error('Unreadable prior draft')
          draft={text:d.text,reply:d.reply,status:d.status}
        }catch{unreadable=true}
      }
    }
    entry.current={scope,draft,storageError,unreadable};setView(entry.current)
  },[scope])
  function persist(draft:ThreadDraft,unreadable=false){
    if(!scope||active.current!==scope||entry.current.scope!==scope)return false
    let storageError=false
    try{if(!draft.text&&!draft.reply&&!draft.status)sessionStorage.removeItem(scope);else sessionStorage.setItem(scope,JSON.stringify(draft))}
    catch{storageError=true}
    entry.current={scope,draft,storageError,unreadable};setView(entry.current);return true
  }
  const current=()=>!!scope&&active.current===scope&&entry.current.scope===scope
  function edit(text:string){if(current()&&!entry.current.unreadable&&!entry.current.draft.reply)persist({...entry.current.draft,text})}
  function prepareReply():ReplyIntent|null{
    if(!current()||entry.current.unreadable)return null
    if(entry.current.draft.reply)return entry.current.draft.reply
    const message=entry.current.draft.text.trim()
    if(!message)return null
    const reply={key:crypto.randomUUID(),message}
    persist({...entry.current.draft,reply});return reply
  }
  function prepareStatus(status:string):StatusIntent|null{
    if(!current()||entry.current.unreadable)return null
    if(entry.current.draft.status)return entry.current.draft.status
    if(!actualStatus(status))return null
    const attempt={key:crypto.randomUUID(),status}
    persist({...entry.current.draft,status:attempt});return attempt
  }
  function clearReply(key:string){if(current()&&entry.current.draft.reply?.key===key)persist({...entry.current.draft,text:'',reply:null})}
  function clearStatus(key:string){if(current()&&entry.current.draft.status?.key===key)persist({...entry.current.draft,status:null})}
  function discardReply(){if(current())persist({...entry.current.draft,text:'',reply:null})}
  function discardStatus(){if(current())persist({...entry.current.draft,status:null})}
  function discardUnreadable(){if(current())persist(blank())}
  return {ready:!!scope&&view.scope===scope,draft:view.scope===scope?view.draft:blank(),storageError:view.storageError,unreadable:view.unreadable,edit,prepareReply,prepareStatus,clearReply,clearStatus,discardReply,discardStatus,discardUnreadable,isCurrent:current}
}

function parsedState(v:unknown):SupportThreadState|null{
  if(!v||typeof v!=='object')return null
  const s=v as SupportThreadState
  return actualStatus(s.status)?{status:s.status,updatedAt:validTime(s.updatedAt)?s.updatedAt:undefined,resolvedAt:s.resolvedAt===null?null:validTime(s.resolvedAt)?s.resolvedAt:undefined}:null
}
function parseReply(json:unknown,ticketId:string,attempt:ReplyIntent):{receipt:ReplyReceipt;message:SupportThreadMessage}|null{
  if(!json||typeof json!=='object')return null
  const j=json as {success?:boolean;replayed?:boolean;data?:SupportThreadMessage;ticketState?:unknown;replyReceipt?:{id:string;ticketId:string;status:string;createdAt:string}}
  const m=j.data,r=j.replyReceipt,state=parsedState(j.ticketState)
  if(!j.success||typeof j.replayed!=='boolean'||!m||!validId(m.id)||!validId(m.senderId)||m.message!==attempt.message||!validTime(m.createdAt)||!state||r?.id!==m.id||r.ticketId!==ticketId||!actualStatus(r.status)||!validTime(r.createdAt))return null
  return {receipt:{kind:'reply',...r,replayed:j.replayed,state},message:m}
}
function parseStatus(json:unknown,ticketId:string,attempt:StatusIntent):StatusReceipt|null{
  if(!json||typeof json!=='object')return null
  const j=json as {success?:boolean;replayed?:boolean;data?:{id:string;status:string;updatedAt:string;resolvedAt?:string|null};statusReceipt?:{ticketId:string;fromStatus:string;status:string;changed:boolean;updatedAt:string;resolvedAt?:string|null}}
  const state=parsedState(j.data),r=j.statusReceipt
  if(!j.success||typeof j.replayed!=='boolean'||j.data?.id!==ticketId||!state||r?.ticketId!==ticketId||r.status!==attempt.status||!actualStatus(r.fromStatus)||typeof r.changed!=='boolean'||!validTime(r.updatedAt))return null
  return {kind:'status',...r,replayed:j.replayed,state}
}

export function SupportThreadActions({owner,rail,ticketId,currentStatus,canReply,statusOptions,onRecorded,onRefresh,token}:{owner:string|null|undefined;rail:SupportRail;ticketId:string;currentStatus:string;canReply:boolean;statusOptions:readonly string[];onRecorded:(state:SupportThreadState,message?:SupportThreadMessage)=>void;onRefresh:()=>void;token?:string|null}){
  const {t}=useWebLocale()
  const intents=useThreadDraft(owner,rail,ticketId)
  const [busy,setBusy]=useState<'reply'|'status'|null>(null)
  const busyRef=useRef(false)
  const [error,setError]=useState('')
  const [existingRef,setExistingRef]=useState('')
  const [receipt,setReceipt]=useState<Receipt|null>(null)
  const path=supportThreadPath(rail,ticketId)
  const headers=(key:string)=>({'Content-Type':'application/json','Idempotency-Key':key,...(token?{'Authorization':'Bearer '+token}:{})})
  const begin=(kind:'reply'|'status')=>{busyRef.current=true;setBusy(kind);setError('');setExistingRef('');setReceipt(null)}
  const finish=()=>{busyRef.current=false;if(intents.isCurrent())setBusy(null)}
  const failure=(json:{error?:string;existingMessageId?:string;existingTicketId?:string}|null)=>{
    if(!intents.isCurrent())return
    setError(json?.error||t('Could not verify this support response. Retry the exact earlier action.'))
    setExistingRef(json?.existingMessageId||json?.existingTicketId||'')
  }
  const reply=async()=>{
    if(busyRef.current||(!canReply&&!intents.draft.reply))return
    const attempt=intents.prepareReply();if(!attempt)return
    begin('reply')
    try{
      const res=await fetch(rail==='buyer'?path+'/messages':path,{method:'POST',credentials:'include',headers:headers(attempt.key),body:JSON.stringify({message:attempt.message})})
      const j=await res.json().catch(()=>null),actual=res.ok?parseReply(j,ticketId,attempt):null
      if(!actual){failure(j);return}
      if(intents.isCurrent()){intents.clearReply(attempt.key);setReceipt(actual.receipt);onRecorded(actual.receipt.state,actual.message)}
    }catch{failure(null)}finally{finish()}
  }
  const status=async(selected:string)=>{
    if(busyRef.current||!statusOptions.includes(selected))return
    const attempt=intents.prepareStatus(selected);if(!attempt||attempt.status!==selected)return
    begin('status')
    try{
      const res=await fetch(path,{method:'PATCH',credentials:'include',headers:headers(attempt.key),body:JSON.stringify({status:attempt.status})})
      const j=await res.json().catch(()=>null),actual=res.ok?parseStatus(j,ticketId,attempt):null
      if(!actual){failure(j);return}
      if(intents.isCurrent()){intents.clearStatus(attempt.key);setReceipt(actual);onRecorded(actual.state)}
    }catch{failure(null)}finally{finish()}
  }
  const draft=intents.draft
  return <div className="space-y-3 min-w-0" data-support-thread-actions={ticketId}>
    {intents.storageError&&<p role="status" className="text-xs text-muted-foreground">{t('Could not save this thread draft for reload. Keep this page open to retry.')}</p>}
    {intents.unreadable&&<div role="alert" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><p>{t('Earlier thread draft cannot be read. Review the actual conversation before starting a new action.')}</p><Button variant="outline" className="min-h-11 whitespace-normal h-auto" onClick={()=>{intents.discardUnreadable();onRefresh()}}>{t('Discard unreadable local draft')}</Button></div>}
    {error&&<p role="alert" className="text-sm text-destructive break-words">{error}</p>}
    {existingRef&&<p className="text-xs break-all">{t('Existing reference')}: {existingRef}</p>}
    {receipt&&<div role="status" data-support-action-receipt={receipt.kind} className="rounded-xl border border-green-600/40 bg-green-50 dark:bg-green-950/30 p-3 text-sm space-y-1 text-green-950 dark:text-green-100">
      <p className="font-semibold">{t(receipt.kind==='reply'?(receipt.replayed?'Earlier reply recovered':'Reply recorded'):(receipt.replayed?'Earlier status decision recovered':'Status decision recorded'))}</p>
      {receipt.kind==='reply'?<p>{t('Message reference')}: <span className="font-mono text-xs break-all">{receipt.id}</span></p>:<p>{t('Original status decision')}: {t(label(receipt.fromStatus))} → {t(label(receipt.status))}{!receipt.changed?' · '+t('No change was needed'):''}</p>}
      {receipt.kind==='reply'&&<p>{t('Original status after reply')}: {t(label(receipt.status))}</p>}
      <p>{t('Status in verified response')}: {t(label(receipt.state.status))}</p>
      <p>{t('Recorded action time')}: {new Date(receipt.kind==='reply'?receipt.createdAt:receipt.updatedAt).toLocaleString()}</p>
    </div>}
    {draft.reply?<div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
      <p className="font-semibold text-sm">{t('Earlier reply response not confirmed')}</p>
      <p className="text-sm whitespace-pre-wrap break-words">{draft.reply.message}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11 whitespace-normal h-auto" disabled={!!busy||!intents.ready} onClick={()=>void reply()}>{t(busy==='reply'?'Recovering…':'Recover exact reply')}</Button>
        <Button type="button" variant="outline" className="min-h-11 whitespace-normal h-auto" disabled={!!busy} onClick={()=>{intents.discardReply();setError('');setExistingRef('')}}>{t('Start a new reply instead')}</Button>
      </div>
    </div>:canReply&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void reply()}}>
      <label className="text-sm font-medium" htmlFor={'support-reply-'+ticketId}>{t('Reply to support thread')}</label>
      <textarea id={'support-reply-'+ticketId} value={draft.text} onChange={e=>intents.edit(e.target.value)} rows={3} {...(rail==='seller'?{maxLength:4000}:{})} disabled={!!busy||!intents.ready||intents.unreadable} className="block w-full min-w-0 rounded-xl border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" placeholder={t('Type your response…')}/>
      <Button type="submit" className="min-h-11" disabled={!!busy||!intents.ready||intents.unreadable||!draft.text.trim()}><Send className="w-4 h-4 mr-1"/>{t(busy==='reply'?'Sending…':'Send reply')}</Button>
    </form>}
    {draft.status?<div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2">
      <p className="font-semibold text-sm">{t('Earlier status response not confirmed')}</p>
      <p>{t('Requested status')}: {t(label(draft.status.status))}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11 whitespace-normal h-auto" disabled={!!busy||!intents.ready||!statusOptions.includes(draft.status.status)} onClick={()=>void status(draft.status!.status)}>{t(busy==='status'?'Recovering…':'Recover exact status decision')}</Button>
        <Button variant="outline" type="button" className="min-h-11 whitespace-normal h-auto" disabled={!!busy} onClick={()=>{intents.discardStatus();setError('');setExistingRef('')}}>{t('Start a new status decision instead')}</Button>
      </div>
    </div>:statusOptions.length>0&&<div className="flex flex-wrap gap-2" role="group" aria-label={t('Available ticket status actions')}>
      {statusOptions.map(s=><Button key={s} type="button" className="min-h-11 whitespace-normal h-auto" variant="outline" disabled={!!busy||!intents.ready||intents.unreadable||currentStatus===s} onClick={()=>void status(s)}>{t(s==='closed'?'Close Ticket':label(s))}</Button>)}
    </div>}
    {(draft.reply||draft.status||receipt||error)&&<Button variant="ghost" className="min-h-11" type="button" disabled={!!busy} onClick={onRefresh}><RefreshCw className="h-4 w-4 mr-1"/>{t('Refresh actual thread')}</Button>}
  </div>
}
