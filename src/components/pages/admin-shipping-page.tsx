'use client'

import React, {useCallback,useEffect,useRef,useState} from 'react'
import {ArrowLeft,MapPin,Plus,RefreshCw,Scale,Truck,Trash2,Pencil} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {Textarea} from '@/components/ui/textarea'
import {Switch} from '@/components/ui/switch'
import {Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle} from '@/components/ui/dialog'
import {AdminDeliveryMethodsManager} from '@/components/admin/admin-delivery-methods-manager'
import {ShippingQuoteForm} from '@/components/shared/shipping-quote-form'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {useRealtimeRoom} from '@/hooks/use-realtime-room'
import {emptyShippingRateDraft,parseShippingRateDraft,type ShippingRateDraft} from '@/lib/shipping-admin-input'

type Zone={id:string;name:string;districts:string[];isActive:boolean;rateCount:number}
type Method={id:string;name:string;description:string|null;estimatedDays:string|null;isActive:boolean;rateCount:number}
type Rate={id:string;zoneId:string;methodId:string;zoneName:string|null;methodName:string|null;weightMin:number;weightMax:number|null;price:number;freeAbove:number|null}
type Book={zones:Zone[];methods:Method[];rates:Rate[]}
type Tab='zones'|'methods'|'rates'|'quote'|'couriers'
type Editor='zone'|'method'|'rate'|'remove'|null
const amount=(n:number)=>'৳'+n.toLocaleString('en-BD',{minimumFractionDigits:2,maximumFractionDigits:20})
const band=(r:Rate)=>r.weightMin+' kg (inclusive) → '+(r.weightMax===null?'open-ended':r.weightMax+' kg (exclusive)')
const selectStyle='min-h-11 w-full min-w-0 border border-border rounded-lg bg-background px-3 text-sm'
const tabs:Array<[Tab,string]>=[['zones','Zones'],['methods','Zone methods'],['rates','Rates'],['quote','Quote tester'],['couriers','Method directory']]

export function AdminShippingPage(){
  const navigate=useNavigationStore(s=>s.navigate)
  const sessionUser=useAuthStore(s=>s.user)
  const [tab,setTab]=useState<Tab>('zones'),[book,setBook]=useState<Book|null>(null),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[denied,setDenied]=useState(false)
  const [editor,setEditor]=useState<Editor>(null),[editingRate,setEditingRate]=useState<Rate|null>(null),[removeTarget,setRemoveTarget]=useState<Rate|null>(null)
  const [zoneDraft,setZoneDraft]=useState({name:'',districts:''}),[methodDraft,setMethodDraft]=useState({name:'',description:'',estimatedDays:''}),[rateDraft,setRateDraft]=useState<ShippingRateDraft>(emptyShippingRateDraft)
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const sequence=useRef(0),controller=useRef<AbortController|null>(null)
  const load=useCallback(async()=>{
    const seq=++sequence.current
    controller.current?.abort()
    const ctl=new AbortController();controller.current=ctl
    setLoading(true);setLoadError('')
    try{
      const responses=await Promise.all(['zones','methods','rates'].map(kind=>fetch('/api/admin/shipping/'+kind,{credentials:'include',signal:ctl.signal,cache:'no-store'})))
      if(seq!==sequence.current||ctl.signal.aborted)return
      if(responses.some(r=>r.status===401||r.status===403)){setDenied(true);setBook(null);return}
      const [zones,methods,rates]=await Promise.all(responses.map(r=>r.json().catch(()=>null)))
      if(seq!==sequence.current||ctl.signal.aborted)return
      if(responses.some(r=>!r.ok)||[zones,methods,rates].some(j=>!j?.success||!Array.isArray(j.data)))throw Error('Could not confirm the current rate book. Refresh before making changes.')
      setBook({zones:zones.data,methods:methods.data,rates:rates.data});setDenied(false)
    }catch(e){if(seq===sequence.current&&!ctl.signal.aborted){setBook(null);setLoadError(e instanceof Error?e.message:'Could not confirm the current rate book.')}}
    finally{if(seq===sequence.current&&!ctl.signal.aborted)setLoading(false)}
  },[])
  useEffect(()=>{void load();return()=>{sequence.current++;controller.current?.abort()}},[load])
  useEffect(()=>{if(denied)return;const t=setInterval(()=>void load(),30_000);return()=>clearInterval(t)},[denied,load])
  const room=sessionUser?.userType==='admin'&&sessionUser.id?'admin:'+sessionUser.id:''
  useRealtimeRoom(room?[room]:[],{onEvent:message=>{if(message.event==='shipping:changed')void load()}})

  const ready=!!book&&!loading&&!loadError&&!denied&&!busy
  const parsedRate=parseShippingRateDraft(rateDraft)
  const close=()=>{if(!busy){setEditor(null);setError('');setEditingRate(null);setRemoveTarget(null)}}
  const openZone=()=>{setZoneDraft({name:'',districts:''});setError('');setNotice('');setEditor('zone')}
  const openMethod=()=>{setMethodDraft({name:'',description:'',estimatedDays:''});setError('');setNotice('');setEditor('method')}
  const openRate=(rate?:Rate)=>{
    setEditingRate(rate??null);setRateDraft(rate?{zoneId:rate.zoneId,methodId:rate.methodId,weightMin:String(rate.weightMin),weightMax:rate.weightMax===null?'':String(rate.weightMax),price:String(rate.price),freeAbove:rate.freeAbove===null?'':String(rate.freeAbove)}:{...emptyShippingRateDraft})
    setError('');setNotice('');setEditor('rate')
  }
  const mutate=async(path:string,method:string,body:unknown,message:string)=>{
    if(!ready)return
    setBusy(true);setError('');setNotice('')
    try{
      const res=await fetch(path,{method,credentials:'include',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})
      const json=await res.json().catch(()=>null)
      if(!res.ok||json?.success!==true)throw Error(json?.error||'The API did not confirm this change. Your draft is preserved.')
      setNotice(message);setEditor(null);setEditingRate(null);setRemoveTarget(null);await load()
    }catch(e){setError(e instanceof Error?e.message:'The API did not confirm this change. Refresh before retrying.')}
    finally{setBusy(false)}
  }
  const saveZone=()=>void mutate('/api/admin/shipping/zones','POST',{name:zoneDraft.name.trim(),districts:zoneDraft.districts.split(',').map(d=>d.trim()).filter(Boolean)},'Shipping zone saved.')
  const saveMethod=()=>void mutate('/api/admin/shipping/methods','POST',{name:methodDraft.name.trim(),...(methodDraft.description.trim()?{description:methodDraft.description.trim()}:{}),...(methodDraft.estimatedDays.trim()?{estimatedDays:methodDraft.estimatedDays.trim()}: {})},'Shipping method saved.')
  const saveRate=()=>{
    if(!parsedRate)return
    const {zoneId,methodId,...values}=parsedRate
    void mutate('/api/admin/shipping/rates'+(editingRate?'/'+editingRate.id:''),editingRate?'PATCH':'POST',editingRate?values:{zoneId,methodId,...values},editingRate?'Rate updated.':'Rate added to the configured price book.')
  }

  if(denied)return <main className="min-h-screen p-6 space-y-3"><h1 className="text-xl font-bold">Admin access required</h1><p>Shipping configuration is available through the authorized administrator account.</p><Button onClick={()=>navigate('home')}>Back to home</Button></main>
  const districts=Array.from(new Set(book?.zones.filter(z=>z.isActive).flatMap(z=>z.districts)??[]))
  return <main className="min-h-screen max-w-6xl mx-auto px-4 md:px-6 py-4 pb-24 md:pb-10 space-y-5">
    <button className="min-h-11 flex items-center gap-2 text-sm font-medium px-2" onClick={()=>navigate('admin-dashboard')}><ArrowLeft size={18}/> Admin dashboard</button>
    <header className="flex flex-wrap justify-between gap-3"><div className="min-w-0"><h1 className="text-xl md:text-2xl font-bold">Shipping configuration</h1><p className="text-sm text-muted-foreground mt-1">Configure zones, methods and exact BDT rates. These are estimates from the configured book, not connected carrier booking or guaranteed service.</p></div><Button variant="outline" disabled={loading||busy} onClick={()=>void load()} className="min-h-11 gap-2"><RefreshCw size={16}/> Refresh</Button></header>
    {loadError&&<p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{loadError}</p>}
    {loading&&<p role="status" className="text-sm text-muted-foreground">Checking the current rate book…</p>}
    {notice&&<p role="status" className="rounded-lg border border-border p-3 text-sm">{notice}</p>}
    {!editor&&error&&<p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
    {book&&<>
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {([['Zones',book.zones.length],['Zone methods',book.methods.length],['Rates',book.rates.length],['Districts in active zones',districts.length]] as const).map(([name,value])=><div key={name} className="border border-border bg-card rounded-xl p-3 min-w-0"><dt className="text-sm text-muted-foreground break-words">{name}</dt><dd className="text-2xl font-semibold mt-1">{value}</dd></div>)}
      </dl>
      <nav aria-label="Shipping configuration sections" className="flex flex-wrap gap-2">{tabs.map(([key,label])=><button key={key} onClick={()=>{setTab(key);setNotice('');setError('')}} aria-current={tab===key?'page':undefined} className={'min-h-11 px-4 rounded-lg text-sm font-medium border border-border '+(tab===key?'bg-primary text-primary-foreground':'bg-card')}>{label}</button>)}</nav>
      {tab==='zones'&&<section className="space-y-3"><div className="flex flex-wrap gap-2 justify-between items-center"><h2 className="text-lg font-semibold">Zones</h2><Button disabled={!ready} onClick={openZone} className="min-h-11 gap-2"><Plus size={16}/> New zone</Button></div>
        {book.zones.length===0?<p className="text-sm text-muted-foreground">No zones are configured.</p>:<ul className="border border-border bg-card rounded-xl divide-y divide-border">{book.zones.map(z=><li key={z.id} className="p-4 flex flex-wrap justify-between gap-3"><div className="min-w-0 flex-1"><p className="font-medium break-words flex items-center gap-2"><MapPin size={16} className="shrink-0"/>{z.name}</p><p className="text-sm text-muted-foreground break-words mt-1">{z.districts.join(', ')} · {z.rateCount} recorded rates · {z.isActive?'Active':'Inactive'}</p></div><Switch checked={z.isActive} disabled={!ready} aria-label={'Toggle zone '+z.name} onCheckedChange={v=>void mutate('/api/admin/shipping/zones/'+z.id,'PATCH',{isActive:v},'Zone setting saved.')}/></li>)}</ul>}
      </section>}
      {tab==='methods'&&<section className="space-y-3"><div className="flex flex-wrap gap-2 justify-between items-center"><h2 className="text-lg font-semibold">Zone methods</h2><Button disabled={!ready} onClick={openMethod} className="min-h-11 gap-2"><Plus size={16}/> New method</Button></div>
        {book.methods.length===0?<p className="text-sm text-muted-foreground">No zone methods are configured.</p>:<ul className="border border-border bg-card rounded-xl divide-y divide-border">{book.methods.map(m=><li key={m.id} className="p-4 flex flex-wrap justify-between gap-3"><div className="min-w-0 flex-1"><p className="font-medium break-words flex items-center gap-2"><Truck size={16} className="shrink-0"/>{m.name}</p><p className="text-sm text-muted-foreground break-words mt-1">{m.rateCount} recorded rates · {m.isActive?'Active':'Inactive'}{m.estimatedDays?' · Configured estimate: '+m.estimatedDays:''}</p>{m.description&&<p className="text-sm break-words">{m.description}</p>}</div><Switch checked={m.isActive} disabled={!ready} aria-label={'Toggle method '+m.name} onCheckedChange={v=>void mutate('/api/admin/shipping/methods/'+m.id,'PATCH',{isActive:v},'Method setting saved.')}/></li>)}</ul>}
      </section>}
      {tab==='rates'&&<section className="space-y-3"><div className="flex flex-wrap gap-2 justify-between items-center"><h2 className="text-lg font-semibold">Weight-band price book</h2><Button disabled={!ready||!book.zones.length||!book.methods.length} onClick={()=>openRate()} className="min-h-11 gap-2"><Plus size={16}/> New rate</Button></div>
        {!book.zones.length||!book.methods.length?<p className="text-sm text-muted-foreground">Create a zone and a method before entering a rate.</p>:book.rates.length===0?<p className="text-sm text-muted-foreground">No rates have been configured.</p>:<ul className="border border-border bg-card rounded-xl divide-y divide-border">{book.rates.map(r=><li key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div className="min-w-0 flex-1"><p className="font-medium break-words flex gap-2 items-center"><Scale size={16} className="shrink-0"/>{r.zoneName??'Unknown zone'} × {r.methodName??'Unknown method'}</p><p className="text-sm text-muted-foreground break-words mt-1">{band(r)} · {amount(r.price)} BDT · {r.freeAbove===null?'No subtotal waiver':'Waiver at or above '+amount(r.freeAbove)}</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" disabled={!ready} onClick={()=>openRate(r)} aria-label={'Edit rate '+r.zoneName+' '+r.methodName+' '+band(r)} className="min-h-11 gap-1"><Pencil size={15}/> Edit</Button><Button variant="outline" disabled={!ready} onClick={()=>{setRemoveTarget(r);setEditor('remove');setError('');setNotice('')}} aria-label={'Remove rate '+r.zoneName+' '+r.methodName+' '+band(r)} className="min-h-11 gap-1"><Trash2 size={15}/> Remove</Button></div></li>)}</ul>}
      </section>}
      {tab==='quote'&&<section className="space-y-3"><h2 className="text-lg font-semibold">Configured quote tester</h2><ShippingQuoteForm districts={districts}/></section>}
      {tab==='couriers'&&<AdminDeliveryMethodsManager/>}
    </>}
    <Dialog open={editor!==null} onOpenChange={open=>{if(!open)close()}}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-md max-h-[85vh] overflow-y-auto">
        {editor==='zone'&&<>
          <DialogHeader><DialogTitle>New shipping zone</DialogTitle><DialogDescription>List actual destination districts. Each district can belong to at most one active zone.</DialogDescription></DialogHeader>
          <label className="block text-sm font-medium">Zone name<Input value={zoneDraft.name} maxLength={80} onChange={e=>setZoneDraft(d=>({...d,name:e.target.value}))} className="min-h-11 mt-1"/></label>
          <label className="block text-sm font-medium">Districts (comma-separated)<Textarea value={zoneDraft.districts} onChange={e=>setZoneDraft(d=>({...d,districts:e.target.value}))} className="mt-1"/></label>
          <DialogFooter><Button disabled={!ready||zoneDraft.name.trim().length<2||!zoneDraft.districts.split(',').some(d=>d.trim())} onClick={saveZone}>Create zone</Button></DialogFooter>
        </>}
        {editor==='method'&&<>
          <DialogHeader><DialogTitle>New zone shipping method</DialogTitle><DialogDescription>Enter the actual operator-listed method. Creating this record does not connect a carrier.</DialogDescription></DialogHeader>
          <label className="block text-sm font-medium">Method name<Input value={methodDraft.name} maxLength={80} onChange={e=>setMethodDraft(d=>({...d,name:e.target.value}))} className="min-h-11 mt-1"/></label>
          <label className="block text-sm font-medium">Description<Input value={methodDraft.description} maxLength={200} onChange={e=>setMethodDraft(d=>({...d,description:e.target.value}))} className="min-h-11 mt-1"/></label>
          <label className="block text-sm font-medium">Configured transit estimate (optional)<Input value={methodDraft.estimatedDays} maxLength={60} onChange={e=>setMethodDraft(d=>({...d,estimatedDays:e.target.value}))} className="min-h-11 mt-1"/></label>
          <DialogFooter><Button disabled={!ready||methodDraft.name.trim().length<2} onClick={saveMethod}>Create method</Button></DialogFooter>
        </>}
        {editor==='rate'&&<>
          <DialogHeader><DialogTitle>{editingRate?'Edit configured rate':'New configured rate'}</DialogTitle><DialogDescription>Enter an explicit amount and weight band using Latin or Bangla digits. Minimum is inclusive, maximum exclusive. Blank maximum means open-ended; blank waiver means none. A written zero is intentional. Monetary fields allow up to two decimal places.</DialogDescription></DialogHeader>
          <label className="block text-sm font-medium">Zone<select aria-label="Zone" className={selectStyle+' mt-1'} disabled={!!editingRate||busy} value={rateDraft.zoneId} onChange={e=>setRateDraft(d=>({...d,zoneId:e.target.value}))}><option value="">Select actual zone</option>{book?.zones.map(z=><option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
          <label className="block text-sm font-medium">Method<select aria-label="Method" className={selectStyle+' mt-1'} disabled={!!editingRate||busy} value={rateDraft.methodId} onChange={e=>setRateDraft(d=>({...d,methodId:e.target.value}))}><option value="">Select actual method</option>{book?.methods.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {([['weightMin','Minimum weight (kg)'],['weightMax','Maximum weight (kg, optional)'],['price','Configured price (BDT)'],['freeAbove','Waiver at or above (BDT, optional)']] as const).map(([key,label])=><label key={key} className="block text-sm font-medium min-w-0">{label}<Input aria-label={label} type="text" inputMode="decimal" disabled={busy} value={rateDraft[key]} className="min-h-11 mt-1" onChange={e=>setRateDraft(d=>({...d,[key]:e.target.value}))}/></label>)}
          </div>
          <p className="text-sm text-muted-foreground">{parsedRate?'Exact values ready to save.':'Enter the required exact price and minimum; any supplied maximum must exceed the minimum and any supplied waiver must be valid.'}</p>
          <DialogFooter><Button disabled={!ready||!parsedRate} onClick={saveRate}>{editingRate?'Save configured rate':'Add configured rate'}</Button></DialogFooter>
        </>}
        {editor==='remove'&&removeTarget&&<>
          <DialogHeader><DialogTitle>Remove configured rate?</DialogTitle><DialogDescription>Removing this rate changes future matching quotes. Historical order snapshots retain their recorded charges.</DialogDescription></DialogHeader>
          <p className="text-sm">{removeTarget.zoneName} × {removeTarget.methodName} · {band(removeTarget)} · {amount(removeTarget.price)}</p>
          <DialogFooter><Button variant="outline" onClick={close} disabled={busy}>Cancel</Button><Button variant="destructive" disabled={!ready} onClick={()=>void mutate('/api/admin/shipping/rates/'+removeTarget.id,'DELETE',undefined,'Configured rate removed.')}>Remove rate</Button></DialogFooter>
        </>}
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        {editor!=='remove'&&<Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>}
      </DialogContent>
    </Dialog>
  </main>
}
export default AdminShippingPage
