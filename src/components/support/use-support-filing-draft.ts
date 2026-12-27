'use client'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'

export type SupportDraftFields={category:string;priority:string;subject:string;description:string;relatedOrderId:string;relatedShipmentId?:string;relatedShipmentLabel?:string}
type Draft={form:SupportDraftFields;key:string;intent:string}
const validKey=(key:unknown):key is string=>typeof key==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(key)
const fresh=(form:SupportDraftFields):Draft=>({form:{...form},key:'',intent:''})

/** Only this actor, support rail and explicit review/order context may reuse
 * a draft. A retry key is reserved locally before sending the exact normalized
 * intent. Successful filing clears only that draft; a deliberately new ticket
 * receives a new key. No automatic network write is performed. */
export function useSupportFilingDraft(owner:string|null|undefined,rail:'buyer'|'seller',context:string,initial:SupportDraftFields){
  const scope=owner?'zylod-support-draft-v1:'+encodeURIComponent(owner)+':'+rail+':'+encodeURIComponent(context):''
  const active=useRef('')
  const defaultFields=useRef(initial)
  const entry=useRef<{scope:string;draft:Draft}>({scope:'',draft:fresh(initial)})
  const [view,setView]=useState<{scope:string;draft:Draft}>(()=>({scope:'',draft:fresh(initial)}))
  const [storageError,setStorageError]=useState(false)
  useLayoutEffect(()=>{defaultFields.current=initial},[initial])
  useLayoutEffect(()=>{
    active.current=scope
    return()=>{if(active.current===scope)active.current=''}
  },[scope])
  useEffect(()=>{
    const defaults=defaultFields.current
    let draft=fresh(defaults),error=false
    try{
      if(scope){
        const raw=sessionStorage.getItem(scope)
        if(raw){
          const value=JSON.parse(raw)
          if(value?.form&&typeof value.form==='object'){
            for(const field of Object.keys(defaults) as Array<keyof SupportDraftFields>){
              if(typeof value.form[field]==='string')draft.form[field]=value.form[field]
            }
          }
          if(validKey(value?.key)&&typeof value.intent==='string'){draft.key=value.key;draft.intent=value.intent}
        }
      }
    }catch{error=true}
    entry.current={scope,draft};setView(entry.current);setStorageError(error)
  },[scope])
  function persist(draft:Draft){
    if(!scope||active.current!==scope||entry.current.scope!==scope)return false
    entry.current={scope,draft};setView(entry.current)
    try{sessionStorage.setItem(scope,JSON.stringify(draft));setStorageError(false);return true}
    catch{setStorageError(true);return false}
  }
  function setForm(value:SupportDraftFields|((old:SupportDraftFields)=>SupportDraftFields)){
    if(!scope||entry.current.scope!==scope)return
    persist({...entry.current.draft,form:typeof value==='function'?value(entry.current.draft.form):value})
  }
  function prepare(payload:Record<string,unknown>){
    if(!scope||active.current!==scope||entry.current.scope!==scope)return null
    const intent=JSON.stringify(payload)
    const key=entry.current.draft.intent===intent&&validKey(entry.current.draft.key)?entry.current.draft.key:crypto.randomUUID()
    persist({...entry.current.draft,key,intent})
    return key
  }
  function discardPrepared(){
    if(!scope||active.current!==scope||entry.current.scope!==scope)return
    persist({...entry.current.draft,key:'',intent:''})
  }
  function clear(){
    if(!scope||active.current!==scope)return
    entry.current={scope,draft:fresh(defaultFields.current)};setView(entry.current)
    try{sessionStorage.removeItem(scope);setStorageError(false)}catch{setStorageError(true)}
  }
  return {scope,ready:!!scope&&view.scope===scope,form:view.scope===scope?view.draft.form:initial,setForm,prepare,clear,discardPrepared,preparedIntent:view.scope===scope&&validKey(view.draft.key)?view.draft.intent:'',storageError,retryStorage:()=>persist(entry.current.draft),isCurrent:()=>active.current===scope}
}
