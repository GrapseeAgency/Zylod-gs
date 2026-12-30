'use client'
import { useEffect, useState } from 'react'
import { MessageSquarePlus, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useWebLocale } from '@/lib/web-locale'
import { useAuthStore } from '@/store/auth-store'

export interface StorefrontReviewRow { id:string; rating:number; comment:string|null; createdAt:string; buyerName:string|null; mine?:boolean }
type ReviewWindow = { total:number; average:number|null; items:StorefrontReviewRow[]; mine:StorefrontReviewRow|null; canWrite:boolean; nextCursor:string|null }
export default function StorefrontReviews({supplierId,onChanged}:{supplierId:string;onChanged?:()=>void}){
  const {language,t}=useWebLocale()
  // A guest view must not keep a previous buyer's private controls after sign-out.
  const viewer=useAuthStore(s=>s.isAuthenticated?s.user?.id||'signed-in':'guest')
  return <ReviewBody key={supplierId+':'+viewer} supplierId={supplierId} onChanged={onChanged} language={language} t={t}/>
}
function ReviewBody({supplierId,onChanged,language,t}:{supplierId:string;onChanged?:()=>void;language:string;t:(s:string)=>string}){
  const [trail,setTrail]=useState<string[]>(['']),[attempt,reload]=useState(0)
  const [state,setState]=useState<{key:string;data?:ReviewWindow;error?:boolean}|null>(null)
  const [dialog,setDialog]=useState(false),[pick,setPick]=useState(0),[comment,setComment]=useState('')
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[writeError,setWriteError]=useState('')
  const [unknown,setUnknown]=useState(false)
  const [confirmRemove,setConfirmRemove]=useState<string|null>(null)
  const cursor=trail.at(-1)||'',key=JSON.stringify([cursor,attempt])
  const view=state?.key===key?state:null,data=view?.data
  const locale=language==='bn'?'bn-BD':'en-BD',number=new Intl.NumberFormat(locale)
  const service='/api/suppliers/'+encodeURIComponent(supplierId)
  useEffect(()=>{
    const ctl=new AbortController()
    fetch(service+'/review-window?'+new URLSearchParams(cursor?{after:cursor}:{}),{cache:'no-store',credentials:'include',signal:ctl.signal})
      .then(async r=>{const j=await r.json();if(!r.ok||!j?.success||!Array.isArray(j.data?.items))throw Error()
        if(!ctl.signal.aborted)setState({key,data:j.data})})
      .catch(()=>{if(!ctl.signal.aborted)setState({key,error:true})})
    return ()=>ctl.abort()
  },[service,cursor,key])
  const changed=()=>{reload(n=>n+1);onChanged?.()}
  const publish=async()=>{
    if(busy||unknown||!pick||!data?.canWrite)return
    setBusy(true);setWriteError('');setNotice('')
    try{
      const res=await fetch(service+'/reviews',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({rating:pick,...(comment.trim()?{comment:comment.trim()}:{})})})
      const j=await res.json()
      if(!res.ok||!j?.success||!j.data?.id){setUnknown(res.status>=500||res.status===409||res.ok);setWriteError(j?.error||t('Could not confirm publication. Reload the reviews before retrying.'));return}
      setDialog(false);setTrail(['']);setNotice(t('Review published'));changed()
    }catch{setUnknown(true);setWriteError(t('Could not confirm publication. Reload the reviews before retrying.'))}
    finally{setBusy(false)}
  }
  // A lost response is not permission to post twice. Read the current buyer's
  // row without writing, keeping the draft intact until the buyer sees evidence.
  const checkSaved=async()=>{
    if(busy)return
    setBusy(true)
    try{
      const r=await fetch(service+'/review-window',{credentials:'include',cache:'no-store'})
      const j=await r.json()
      if(!r.ok||!j?.success)throw Error()
      const saved:StorefrontReviewRow|null=j.data.mine
      if(saved){
        if(saved.rating!==pick||(saved.comment||'')!==comment.trim()){
          setWriteError(t('A different review is already saved. Close this draft to see it.'));changed();return
        }
        setUnknown(false);setDialog(false);setTrail(['']);setNotice(t('Your saved review matches this draft.'));changed()
      }else if(j.data.canWrite){setUnknown(false);setWriteError(t('No review is saved. Your draft is ready to publish.'))}
      else{setWriteError(t('This account cannot publish a review for this supplier.'));changed()}
    }catch{setWriteError(t('Could not read store reviews.'))}
    finally{setBusy(false)}
  }
  const remove=async(id:string)=>{
    if(busy||confirmRemove!==id)return
    setBusy(true);setNotice('')
    try{
      const res=await fetch(service+'/reviews?'+new URLSearchParams({reviewId:id}),{method:'DELETE',credentials:'include'})
      const j=await res.json()
      if(!res.ok||!j?.success){setNotice(t(res.status===409?'Your review changed. The replacement was not removed.':'Removal could not be confirmed. Check your current review.'));changed();return}
      setNotice(t('Review removed'));changed()
    }catch{setNotice(t('Removal could not be confirmed. Check your current review.'));changed()}
    finally{setConfirmRemove(null);setBusy(false)}
  }
  const row=(r:StorefrontReviewRow)=><article key={r.id} className="min-w-0 space-y-2 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-1"><strong className="break-words">{r.buyerName||t('Anonymous buyer')}</strong>
      <span className="inline-flex items-center gap-1"><Star aria-hidden="true" size={14}/>{number.format(r.rating)} / {number.format(5)}</span></div>
    <time dateTime={r.createdAt} className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleDateString(locale,{year:'numeric',month:'short',day:'numeric'})}</time>
    {r.comment&&<p className="whitespace-pre-wrap break-words text-sm">{r.comment}</p>}
    {r.mine&&<div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-semibold">{t('Your review')}</span>
      {confirmRemove===r.id?<><Button size="sm" variant="destructive" disabled={busy} onClick={()=>void remove(r.id)}>{t('Confirm removal')}</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={()=>setConfirmRemove(null)}>{t('Cancel')}</Button></>:
        <Button size="sm" variant="outline" disabled={busy} onClick={()=>setConfirmRemove(r.id)}>{t('Remove my review')}</Button>}
    </div>}
  </article>
  return <section aria-label={t('Store reviews')} className="space-y-4">
    {notice&&<p role="status" className="rounded-md border p-3 text-sm">{notice}</p>}
    {!view?<p role="status">{t('Loading store reviews…')}</p>:view.error?<div role="alert" className="space-y-2"><p>{t('Could not read store reviews.')}</p>
      <Button variant="outline" onClick={()=>reload(n=>n+1)}>{t('Try again')}</Button></div>:null}
    {data&&<>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="font-bold">{t('Store reviews')}</h2><p className="text-sm">{t('Reviews')}: {number.format(data.total)}{data.average!==null?' · '+t('Rating')+': '+number.format(Math.round(data.average*10)/10)+' / '+number.format(5):''}</p></div>
        {data.canWrite&&<Button onClick={()=>{setPick(0);setComment('');setWriteError('');setUnknown(false);setDialog(true)}}><MessageSquarePlus size={16}/>{t('Write a review')}</Button>}
      </header>
      {!data.canWrite&&!data.mine&&<p className="text-xs text-muted-foreground">{t('One review per buyer with an order from this supplier.')}</p>}
      {data.mine&&!data.items.some(r=>r.id===data.mine?.id)&&<aside aria-label={t('Your review')}>{row(data.mine)}</aside>}
      {!data.items.length?<p>{t(data.total?'No more reviews at this position.':'No recorded reviews')}</p>:
        <div className="space-y-3" aria-label={t('Reviews, newest first')}>{data.items.map(row)}</div>}
    </>}
    {(trail.length>1||data?.nextCursor)&&<nav aria-label={t('Store review pages')} className="flex flex-wrap items-center gap-2">
      <Button disabled={trail.length===1||busy} variant="outline" onClick={()=>{setConfirmRemove(null);setTrail(old=>old.slice(0,-1))}}>{t('Newer reviews')}</Button>
      <span>{t('Page')} {number.format(trail.length)}</span>
      <Button disabled={!data?.nextCursor||busy} variant="outline" onClick={()=>{if(data?.nextCursor){setConfirmRemove(null);setTrail(old=>[...old,data.nextCursor!])}}}>{t('Older reviews')}</Button>
    </nav>}
    <Dialog open={dialog} onOpenChange={open=>{if(!busy)setDialog(open)}}>
      <DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>{t('Review this supplier')}</DialogTitle>
        <DialogDescription>{t('One review per buyer with an order from this supplier.')}</DialogDescription></DialogHeader>
        <fieldset><legend>{t('Rating')}</legend><div className="flex flex-wrap gap-1">{[1,2,3,4,5].map(i=><Button key={i} disabled={busy||unknown} variant={i===pick?'default':'outline'} aria-pressed={i===pick} onClick={()=>setPick(i)}>{number.format(i)}</Button>)}</div></fieldset>
        <label className="text-sm">{t('Comment (optional)')}<Textarea disabled={busy||unknown} value={comment} onChange={e=>setComment(e.target.value)} rows={4} maxLength={1000}/></label>
        {writeError&&<p role="alert">{writeError}</p>}
        <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy} onClick={()=>setDialog(false)}>{t('Cancel')}</Button>
          {unknown?<Button disabled={busy} onClick={()=>void checkSaved()}>{t('Check my saved review')}</Button>:<Button disabled={!pick||busy} onClick={()=>void publish()}>{t('Publish review')}</Button>}</div>
      </DialogContent>
    </Dialog>
  </section>
}
