'use client'
import {useEffect,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useAuthStore} from '@/store/auth-store'
import {useNavigationStore} from '@/store/navigation-store'
import {useWebLocale} from '@/lib/web-locale'

type Props={supplierId:string;relationship?:string;onChanged?:()=>void;allowCreate?:boolean}
export function SupplierFollowControl(props:Props){
  const {t}=useWebLocale(),navigate=useNavigationStore(s=>s.navigate)
  const user=useAuthStore(s=>s.isAuthenticated?s.user:null)
  if(!user)return <Button variant="outline" className="min-h-11 whitespace-normal" onClick={()=>navigate('login')}>{t('Sign in to save this supplier')}</Button>
  if(user.userType!=='buyer')return null
  return <Control key={JSON.stringify([user.id,props.supplierId,props.relationship])} {...props}/>
}
function Control({supplierId,relationship,onChanged,allowCreate=true}:Props){
  const {t}=useWebLocale(),target='/api/suppliers/'+encodeURIComponent(supplierId)+'/favorite'
  const [saved,setSaved]=useState<string|null|undefined>(relationship)
  const [failed,setFailed]=useState(false),[retry,setRetry]=useState(0),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[message,setMessage]=useState('')
  useEffect(()=>{
    if(relationship&&retry===0)return
    const ctl=new AbortController()
    setFailed(false)
    fetch(target,{signal:ctl.signal,credentials:'include',cache:'no-store'}).then(async r=>{
      const j=await r.json();if(!r.ok||!j?.success||typeof j.data?.following!=='boolean'||(j.data.following&&!j.data.relationshipId))throw Error()
      if(!ctl.signal.aborted)setSaved(j.data.following?j.data.relationshipId:null)
    }).catch(()=>{if(!ctl.signal.aborted)setFailed(true)})
    return ()=>ctl.abort()
  },[target,relationship,retry])
  const mutate=async()=>{
    if(busy||saved===undefined||failed||(!saved&&!allowCreate))return
    const removing=!!saved
    if(removing&&!confirm){setConfirm(true);setMessage('');return}
    setBusy(true);setMessage('')
    try{
      const r=await fetch(target+(removing?'?'+new URLSearchParams({relationshipId:saved!}):''),{method:removing?'DELETE':'POST',credentials:'include'})
      const j=await r.json()
      if(!r.ok||!j?.success||(!removing&&(!j.data?.id||j.data?.supplierId!==supplierId)))throw Error(r.status===409?'changed':'uncertain')
      setSaved(removing?null:j.data.id);setMessage(t(removing?'Supplier removed from saved list.':'Supplier saved.'));onChanged?.()
    }catch(e){
      // A timeout/changed relationship is not proof the write failed. Read the
      // current relationship; never automatically issue a second POST or DELETE.
      setSaved(undefined);setFailed(false);setRetry(n=>n+1)
      setMessage(t(e instanceof Error&&e.message==='changed'?'The saved relationship changed. Checking current status.':'Confirmation was interrupted. Checking current saved status.'));onChanged?.()
    }finally{setConfirm(false);setBusy(false)}
  }
  return <div className="min-w-0 space-y-1">
    {failed?<Button variant="outline" className="min-h-11" onClick={()=>{setSaved(undefined);setRetry(n=>n+1)}}>{t('Retry saved status')}</Button>:
      saved===undefined?<span className="text-xs text-muted-foreground">{t('Checking saved status…')}</span>:
      <div className="flex flex-wrap gap-2">
        {(saved!==null||allowCreate)&&<Button variant="outline" className="min-h-11 whitespace-normal" disabled={busy} onClick={()=>void mutate()}>
          {t(saved?(confirm?'Confirm unfollow':'Unfollow supplier'):'Save supplier')}</Button>}
        {confirm&&<Button variant="ghost" className="min-h-11" disabled={busy} onClick={()=>setConfirm(false)}>{t('Cancel')}</Button>}
      </div>}
    {message&&<p role="status" className="text-xs text-muted-foreground">{message}</p>}
  </div>
}
