'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useWebLocale} from '@/lib/web-locale'
import {supportThreadPath,type SupportRail,type SupportThreadMessage,type SupportThreadState} from './support-thread-actions'

type Conversation=SupportThreadState&{id:string;messages:SupportThreadMessage[];messageCount?:number}
type Cursor={hasMore:boolean;nextCursor:string|null;total:number}
type View<T>={data:T|null;cursor:Cursor|null;latestIds:string[];loading:boolean;loadingOlder:boolean;error:string;notice:string}
const empty=<T,>():View<T>=>({data:null,cursor:null,latestIds:[],loading:true,loadingOlder:false,error:'',notice:''})
const compare=(a:SupportThreadMessage,b:SupportThreadMessage)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||(a.id<b.id?-1:a.id>b.id?1:0)
export function mergeConversationMessages(a:SupportThreadMessage[],b:SupportThreadMessage[]){
  const known=new Map<string,SupportThreadMessage>()
  for(const message of [...a,...b])known.set(message.id,message)
  return [...known.values()].sort(compare)
}
function parseCursor(raw:unknown):Cursor|null{
  if(!raw||typeof raw!=='object')return null
  const p=raw as Cursor
  if(typeof p.hasMore!=='boolean'||!Number.isInteger(p.total)||p.total<0||(p.hasMore&&(typeof p.nextCursor!=='string'||!p.nextCursor)))return null
  return {hasMore:p.hasMore,nextCursor:p.hasMore?p.nextCursor:null,total:p.total}
}

/** The backend returns the latest contiguous chronological window, then
 * older contiguous windows. Never infer missing messages from a count.
 * Refreshing a live thread retains already loaded older pages if the new
 * latest window overlaps the last verified latest window; if it does not,
 * explicitly restart the visible window rather than silently create a gap. */
export function useSupportConversation<T extends Conversation>(rail:SupportRail,id:string,token?:string|null){
  const entry=useRef<View<T>>(empty<T>())
  const [view,setView]=useState<View<T>>(empty<T>)
  const seq=useRef(0)
  const replace=useCallback((next:View<T>)=>{entry.current=next;setView(next)},[])
  const load=useCallback(async(kind:'latest'|'older'='latest',background=false)=>{
    const current=entry.current
    if(kind==='older'&&(!current.cursor?.hasMore||!current.cursor.nextCursor||current.loading||current.loadingOlder))return
    const request=++seq.current
    const next={...current,loading:kind==='latest'&&!background,loadingOlder:kind==='older',error:''}
    replace(next)
    if(!id){replace({...next,loading:false,loadingOlder:false,error:'No ticket reference provided.'});return}
    try{
      const params=new URLSearchParams({limit:'40'})
      if(kind==='older'&&current.cursor?.nextCursor)params.set('cursor',current.cursor.nextCursor)
      const res=await fetch(supportThreadPath(rail,id)+'?'+params.toString(),{credentials:'include',headers:token?{'Authorization':'Bearer '+token}:{}})
      const j=await res.json().catch(()=>null)
      if(request!==seq.current)return
      if(!res.ok||!j?.success||j.data?.id!==id||!Array.isArray(j.data.messages)){
        replace({...entry.current,loading:false,loadingOlder:false,error:j?.error||'Could not load this support ticket.'});return
      }
      const data=j.data as T
      const messages=mergeConversationMessages([],data.messages)
      const page=parseCursor(j.pagination)
      if(kind==='older'&&(!page||page.nextCursor===current.cursor?.nextCursor&&page.hasMore)){
        replace({...entry.current,loading:false,loadingOlder:false,error:'Could not verify the older conversation page. Refresh to retry.'});return
      }
      const latest=entry.current
      let merged=messages,cursor=page,latestIds=messages.map(m=>m.id),notice=''
      if(kind==='older'){
        merged=mergeConversationMessages(latest.data?.messages??[],messages)
        latestIds=latest.latestIds
      }else if(latest.data&&latest.latestIds.length>0&&page){
        const previousIds=new Set(latest.latestIds)
        if(messages.some(m=>previousIds.has(m.id))){
          merged=mergeConversationMessages(latest.data.messages,messages)
          // A previous verified older boundary remains authoritative.
          if(latest.cursor)cursor={...latest.cursor,total:page.total}
        }else if(latest.data.messages.length>0){
          notice='Newer replies arrived beyond the loaded window. Earlier replies can be loaded again.'
        }
      }
      const count=page?.total??(typeof data.messageCount==='number'?data.messageCount:messages.length)
      replace({data:{...data,messages:merged,messageCount:count},cursor,latestIds,loading:false,loadingOlder:false,error:'',notice})
    }catch{
      if(request===seq.current)replace({...entry.current,loading:false,loadingOlder:false,error:'Could not load this support ticket. Refresh to retry.'})
    }
  },[rail,id,token,replace])
  useEffect(()=>{void load();return()=>{seq.current++}},[load])
  const recorded=useCallback((state:SupportThreadState,message?:SupportThreadMessage)=>{
    const current=entry.current
    if(!current.data)return
    const before=current.data.messages
    const within=!message||!current.cursor?.hasMore||!before.length||before.some(m=>m.id===message.id)||compare(message,before[0])>=0
    const messages=message&&within?mergeConversationMessages(before,[message]):before
    replace({...current,data:{...current.data,...state,messages,messageCount:undefined}})
    void load('latest',true)
  },[load,replace])
  return {...view,recorded,refresh:()=>load('latest',true),retry:()=>load('latest',false),loadOlder:()=>load('older',true)}
}

export function SupportConversationWindow({loaded,total,hasMore,loadingOlder,notice,onOlder}:{loaded:number;total?:number;hasMore:boolean;loadingOlder:boolean;notice:string;onOlder:()=>void}){
  const {t}=useWebLocale()
  return <div className="space-y-2" data-support-conversation-window>
    <p role="status" className="text-xs text-muted-foreground" data-actual-loaded={loaded} data-actual-total={total??''}>
      {t('Loaded replies')}: {loaded}{typeof total==='number'?' / '+total:''}
    </p>
    {notice&&<p role="status" className="text-xs text-muted-foreground">{t(notice)}</p>}
    {hasMore&&<Button variant="outline" className="min-h-11 w-full" type="button" disabled={loadingOlder} onClick={onOlder}>{t(loadingOlder?'Loading earlier replies…':'Load earlier replies')}</Button>}
  </div>
}
