'use client'
import {useEffect,useState} from 'react'
import {ArrowLeft, Bell} from 'lucide-react'
import {AccountGate} from '@/components/shared/account-gate'
import {BackInStockButton} from '@/components/shared/back-in-stock-button'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {useWebLocale} from '@/lib/web-locale'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'

type Variant={id:string;variantName:string;variantValue:string;sku:string|null;stockQuantity:number;priceOverride:number|null}
type Product={id:string;name:string;stockQuantity:number;unit:string;bundleSize:number|null;basePrice:number;currency:string;variants:Variant[]}
export function StockAlertCreatePage(){
  const {isAuthenticated,user}=useAuthStore()
  const productId=useNavigationStore(s=>s.pageParams?.productId)
  if(!isAuthenticated)return <AccountGate title="Sign in to view your stock watches" message="Stock watches belong to your account."/>
  return <WatchForm key={JSON.stringify([user?.id,productId])} initialProduct={productId}/>
}
function WatchForm({initialProduct}:{initialProduct?:string}){
  const {t,language}=useWebLocale(), {goBack,navigate}=useNavigationStore()
  const [query,setQuery]=useState(''),[search,setSearch]=useState(''),[retry,setRetry]=useState(0)
  const [rows,setRows]=useState<Product[]|null>(null),[productId,choose]=useState(initialProduct??'')
  const [product,setProduct]=useState<Product|null>(null),[variantId,setVariantId]=useState('')
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  useEffect(()=>{
    const ctrl=new AbortController()
    setProduct(null);setVariantId('');setError('');setRows(null);setBusy(false)
    if(!productId&&!search)return
    setBusy(true)
    ;(async()=>{
      try{
        const r=await fetch(productId?'/api/products/'+encodeURIComponent(productId):'/api/products?'+new URLSearchParams({search,limit:'10'}),{signal:ctrl.signal,cache:'no-store'})
        const j=await r.json()
        if(!r.ok||!j.success||(productId?!j.data?.id:!Array.isArray(j.data)))throw Error()
        if(!ctrl.signal.aborted){if(productId)setProduct(j.data);else setRows(j.data)}
      }catch{if(!ctrl.signal.aborted)setError(productId?'Could not load this listing.':'Could not search listings.')}
      finally{if(!ctrl.signal.aborted)setBusy(false)}
    })()
    return ()=>ctrl.abort()
  },[productId,search,retry])
  const opt=product?.variants?.find(v=>v.id===variantId)
  const numerical=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-BD',{maximumFractionDigits:2})
  const current=opt?opt.stockQuantity:product?.stockQuantity
  const unit=product?.bundleSize!=null&&product.bundleSize>1?t('Bundle')+' ('+numerical(product.bundleSize)+' '+product.unit+')':product?.unit
  const price=opt?.priceOverride??product?.basePrice
  return <section className="mx-auto max-w-xl space-y-4 p-4 sm:p-6"><header className="flex items-center gap-2"><Button variant="ghost" size="icon" onClick={goBack} aria-label={t('Go back')} className="min-h-11 min-w-11"><ArrowLeft/></Button><h1 className="text-xl font-bold">{t('Watch a product')}</h1></header>
    {!productId?<><form className="space-y-2" onSubmit={e=>{e.preventDefault();if(query.trim()){setSearch(query.trim());setRetry(n=>n+1)}}}><label htmlFor="watch-find" className="font-medium">{t('Find a listing')}</label><div className="flex gap-2"><Input id="watch-find" value={query} onChange={e=>setQuery(e.target.value)} className="min-h-11 min-w-0"/><Button disabled={!query.trim()||busy} className="min-h-11">{t('Search')}</Button></div></form>
    {rows&&<div className="space-y-2"><p className="text-sm text-muted-foreground">{t(rows.length?'Choose a listing from these search results.':'No matching listings.')}</p>{rows.map(p=><button key={p.id} type="button" className="block min-h-11 w-full break-words rounded-xl border p-3 text-left font-semibold hover:bg-muted" onClick={()=>choose(p.id)}>{p.name}</button>)}</div>}</>:<Button variant="outline" className="min-h-11" onClick={()=>choose('')}>{t('Choose another listing')}</Button>}
    {busy&&<p role="status">{t('Loading…')}</p>}
    {error&&<p role="alert">{t(error)} <Button variant="outline" onClick={()=>setRetry(n=>n+1)}>{t('Retry')}</Button></p>}
    {product&&<article className="min-w-0 space-y-4 rounded-xl border bg-card p-4"><h2 className="break-words font-semibold">{product.name}</h2>
      {product.variants?.length>0&&<label className="block space-y-1 text-sm"><span>{t('Watch scope')}</span><select className="block min-h-11 w-full min-w-0 rounded-md border bg-background px-2" value={variantId} onChange={e=>setVariantId(e.target.value)}><option value="">{t('Whole listing')}</option>{product.variants.map(v=><option key={v.id} value={v.id}>{v.variantName}: {v.variantValue}{v.sku?' · '+v.sku:''}</option>)}</select></label>}
      <dl className="space-y-1 break-words text-sm"><div><dt className="inline font-medium">{t('Current availability')}: </dt><dd className="inline">{typeof current==='number'&&Number.isFinite(current)?numerical(current)+' '+unit:t('Unknown')}</dd></div>
      <div><dt className="inline font-medium">{t('Listed price')}: </dt><dd className="inline">{typeof price==='number'&&Number.isFinite(price)&&product.currency?(product.currency==='BDT'?'৳':product.currency+' ')+numerical(price)+' / '+unit:t('Unknown')}</dd></div></dl>
      {current!==undefined&&current>0?<p role="status" className="text-sm">{t('Already in stock. No new watch is needed.')}</p>:<BackInStockButton productId={product.id} productName={product.name} stockQuantity={product.stockQuantity} variantId={opt?.id} variantLabel={opt?opt.variantName+': '+opt.variantValue:null} variantStock={opt?.stockQuantity} onRequireLogin={()=>navigate('login')} className="min-h-11 h-auto whitespace-normal py-2"/>}
    </article>}
    <Button variant="outline" className="min-h-11" onClick={()=>navigate('back-in-stock-alerts')}><Bell aria-hidden/>{t('View my stock watches')}</Button>
  </section>
}
export default StockAlertCreatePage
