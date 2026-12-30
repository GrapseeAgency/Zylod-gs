'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useCartStore} from '@/store/cart-store'
import {formatSettlementBdt} from '@/lib/settlement-display'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'

type Saved={id:string;productId:string;variantId:string|null;quantity:number;createdAt:string;product:{id:string;name:string;isActive:boolean;isApproved:boolean;moq:number;supplier:{companyName:string}|null};
  savedTerms:{purchasingUnit:string|null;variantName:string|null;variantValue:string|null;variantSku:string|null;productSku:string|null;currentUnitPrice:number|null;savedLineGoods:number|null;reason:string|null}}
type Review={savedItemId:string;productId:string;variantId:string|null;savedQuantity:number;requestedQuantity:number;purchasingUnit:string|null;currentUnitPrice:number|null;
  previousCartQuantity:number;cartQuantity:number;cartLineGoods:number|null;ready:boolean;reason:string|null;reviewKey:string|null}
type Receipt={savedItemId:string;productId:string;variantId:string|null;addedQuantity:number;cartQuantity:number;currentUnitPrice:number;cartLineGoods:number}
export function SavedProductsWorkspace({itemId,detail=false}:{itemId?:string;detail?:boolean}){
  const {navigate,goBack}=useNavigationStore()
  const buyer=useAuthStore(s=>s.user),sync=useCartStore(s=>s.syncWithApi)
  const [rows,setRows]=useState<Saved[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[guest,setGuest]=useState(false)
  const [limit,setLimit]=useState(20),[sort,setSort]=useState('date'),[draft,setDraft]=useState<Record<string,string>>({})
  const [reviews,setReviews]=useState<Record<string,Review|null>>({}),[messages,setMessages]=useState<Record<string,string>>({})
  const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false),work=useRef(false)
  const load=useCallback(async(signal?:AbortSignal)=>{
    setLoading(true);setError('')
    if(detail&&!itemId){setError('No saved item selected.');setLoading(false);return}
    try{
      const res=await fetch('/api/save-for-later'+(detail?'/'+encodeURIComponent(itemId!):''),{credentials:'include',signal,cache:'no-store'})
      if(res.status===401){setGuest(true);setRows([]);return}
      if(!res.ok)throw Error(res.status===404?'This item is no longer saved.':'Could not load saved items. Please retry.')
      const out=await res.json();if(!out.success)throw Error('Could not load saved items. Please retry.')
      const next:Saved[]=detail?[out.data]:out.data
      if(!Array.isArray(next)||next.some(r=>!r?.savedTerms))throw Error('Saved item terms are unavailable. Please retry.')
      setGuest(false);setRows(next);setDraft(Object.fromEntries(next.map(r=>[r.id,String(r.quantity)])))
      setReviews({});setMessages({});setNotice('')
    }catch(e){if(!signal?.aborted)setError(e instanceof Error?e.message:'Could not load saved items.')}
    finally{if(!signal?.aborted)setLoading(false)}
  },[detail,itemId])
  useEffect(()=>{const c=new AbortController();void load(c.signal);return ()=>c.abort()},[load,buyer?.id])
  const visible=[...rows].sort((a,b)=>sort==='name'?a.product.name.localeCompare(b.product.name):sort==='price'?(a.savedTerms.currentUnitPrice??Infinity)-(b.savedTerms.currentUnitPrice??Infinity):0).slice(0,limit)
  const say=(id:string,text:string)=>setMessages(old=>({...old,[id]:text}))
  const reviewOne=async(r:Saved)=>{
    const raw=draft[r.id]??String(r.quantity)
    if(exactPurchaseQuantity(raw)===null){setReviews(old=>({...old,[r.id]:null}));say(r.id,'Enter a positive quantity with up to two decimal places.');return}
    try{
      const res=await fetch('/api/save-for-later/'+encodeURIComponent(r.id)+'/move-to-cart',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'preview',quantity:raw})})
      const out=await res.json()
      if(!res.ok||!out.success||out.data?.savedItemId!==r.id)throw Error(out?.error||'Could not review this item.')
      setReviews(old=>({...old,[r.id]:out.data}));say(r.id,out.data.ready?'':out.data.reason||'This item cannot be moved.')
    }catch(e){setReviews(old=>({...old,[r.id]:null}));say(r.id,e instanceof Error?e.message:'Could not review this item.')}
  }
  const execute=async(mode:'review'|'confirm'|'remove',targets:Saved[])=>{
    if(work.current||!targets.length)return
    if(mode==='remove'&&!window.confirm('Remove '+targets.length+' saved item'+(targets.length===1?'':'s')+'? Nothing will be added to the cart.'))return
    work.current=true;setBusy(true);setNotice('')
    let done=0
    try{
      for(const r of targets){
        if(mode==='review'){await reviewOne(r);continue}
        const path='/api/save-for-later/'+encodeURIComponent(r.id),rev=reviews[r.id]
        try{
          if(mode==='remove'){
            const res=await fetch(path,{method:'DELETE',credentials:'include'});if(!res.ok)throw Error('Removal was not confirmed. Your saved item is still shown.')
          }else{
            if(!rev?.ready||!rev.reviewKey)continue
            const res=await fetch(path+'/move-to-cart',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'confirm',quantity:String(rev.requestedQuantity),reviewKey:rev.reviewKey})})
            const out=await res.json().catch(()=>null)
            if(res.status===409){
              setReviews(old=>({...old,[r.id]:null}))
              try{
                const refreshed=await fetch(path,{credentials:'include',cache:'no-store'})
                if(refreshed.ok){const item=(await refreshed.json())?.data as Saved|undefined
                  if(item?.id===r.id&&item.savedTerms)setRows(old=>old.map(v=>v.id===r.id?item:v))}
              }catch{/* A new preview remains mandatory even when the saved row cannot be refreshed. */}
              throw Error(out?.error||'Terms changed. Review again.')
            }
            const receipt=out?.data as Receipt|undefined
            if(!res.ok||!out?.success||!receipt||receipt.savedItemId!==r.id||receipt.productId!==r.productId||receipt.variantId!==r.variantId||receipt.addedQuantity!==rev.requestedQuantity)throw Error('Move not confirmed. Check the cart or retry this same review; it will not add twice.')
          }
          setRows(old=>old.filter(x=>x.id!==r.id));done++
        }catch(e){say(r.id,e instanceof Error?e.message:'Could not confirm this operation.')}
      }
      if(mode!=='review'){setNotice((mode==='remove'?'Removed: ':'Moved to cart: ')+done+' of '+targets.length);if(mode==='confirm'&&done&&buyer?.id)void sync(buyer.id)}
    }finally{work.current=false;setBusy(false)}
  }
  const reviewedRows=visible.filter(r=>reviews[r.id]?.ready)
  return <section className="mx-auto min-h-screen w-full max-w-4xl space-y-4 px-4 py-5 pb-24">
    <header className="flex items-start gap-3"><Button variant="outline" onClick={goBack}>Back</Button><div><h1 className="text-xl font-bold">{detail?'Saved item details':'Saved for later'}</h1>
      <p className="text-sm text-muted-foreground">Review the saved selection against current terms before moving it into your cart. This does not place an order.</p></div></header>
    {notice&&<p role="status">{notice}</p>}{error&&<div role="alert">{error} <Button variant="outline" onClick={()=>void load()}>Retry</Button></div>}
    {guest?<div><p>Sign in to see your saved items.</p><Button onClick={()=>navigate('login')}>Sign in</Button></div>:loading?<p>Loading saved items…</p>:<>
      {!error&&!rows.length&&<div><p>{detail?'This item is no longer on your saved list.':'No saved items.'}</p><Button variant="outline" onClick={()=>navigate('cart')}>Open cart</Button></div>}
      {!detail&&!!rows.length&&<div className="flex flex-wrap items-center gap-2"><label>Sort <select className="min-h-11 rounded border bg-background" value={sort} onChange={e=>setSort(e.target.value)}><option value="date">Recently saved</option><option value="name">Name</option><option value="price">Current unit price at saved quantity</option></select></label>
        <Button variant="outline" disabled={busy} onClick={()=>void execute('review',visible)}>Review shown items ({visible.length})</Button>
        <Button disabled={busy||!reviewedRows.length} onClick={()=>void execute('confirm',reviewedRows)}>Move reviewed items ({reviewedRows.length})</Button></div>}
      <div className="grid gap-3">{visible.map(r=>{const t=r.savedTerms,rev=reviews[r.id],active=r.product.isActive&&r.product.isApproved
        return <article key={r.id} className="min-w-0 space-y-2 rounded-xl border bg-card p-4">
          <h2 className="break-words font-semibold">{r.product.name}</h2>{r.product.supplier?.companyName&&<p className="text-sm text-muted-foreground">{r.product.supplier.companyName}</p>}
          <p>Saved quantity: {r.quantity}{t.purchasingUnit?' '+t.purchasingUnit:''}</p>
          {r.variantId&&<p className="break-words text-sm">Saved option: {[t.variantName,t.variantValue,t.variantSku].filter(Boolean).join(' · ')||'no longer available'} <small>({r.variantId})</small></p>}
          {t.reason?<p className="text-sm">{t.reason}</p>:<p>{t.currentUnitPrice!==null&&formatSettlementBdt(t.currentUnitPrice)} / {t.purchasingUnit} · {t.savedLineGoods!==null&&formatSettlementBdt(t.savedLineGoods)} goods at saved quantity</p>}
          {detail&&<p className="text-xs text-muted-foreground">Prices here are current. No price at the time of saving was recorded.</p>}
          {active&&<label className="block text-sm">Quantity to review<input type="text" inputMode="decimal" className="block min-h-11 w-full max-w-64 rounded border bg-background px-3" disabled={busy} value={draft[r.id]??String(r.quantity)} onChange={e=>{const value=e.target.value;setDraft(old=>({...old,[r.id]:value}));setReviews(old=>({...old,[r.id]:null}));say(r.id,'')}}/></label>}
          {rev?.ready&&<div className="rounded border p-3"><strong>Reviewed cart change</strong><p>{rev.previousCartQuantity} already in cart + {rev.requestedQuantity} requested = {rev.cartQuantity} {rev.purchasingUnit}</p>
            <p>{rev.currentUnitPrice!==null&&formatSettlementBdt(rev.currentUnitPrice)} / {rev.purchasingUnit}; {rev.cartLineGoods!==null&&formatSettlementBdt(rev.cartLineGoods)} for the resulting line, before delivery.</p></div>}
          {messages[r.id]&&<p role="status">{messages[r.id]}</p>}
          <div className="flex flex-wrap gap-2">
            {active&&<Button variant="outline" disabled={busy} onClick={()=>void execute('review',[r])}>Review move</Button>}
            {rev?.ready&&<Button disabled={busy} onClick={()=>void execute('confirm',[r])}>Confirm move to cart</Button>}
            {!detail&&<Button variant="ghost" disabled={busy} onClick={()=>navigate('save-for-later-detail',{itemId:r.id})}>Saved item details</Button>}
            {active&&<Button variant="ghost" onClick={()=>navigate('product-detail',{productId:r.productId,...(r.variantId?{variantId:r.variantId}:{})})}>View buying options</Button>}
            <Button variant="ghost" disabled={busy} onClick={()=>void execute('remove',[r])}>Remove saved item</Button>
          </div></article>
      })}</div>
      {rows.length>visible.length&&<Button variant="outline" onClick={()=>setLimit(n=>n+20)}>Show more saved items</Button>}
      {!!rows.length&&<Button variant="outline" onClick={()=>navigate('cart')}>Open cart</Button>}
    </>}
  </section>
}
