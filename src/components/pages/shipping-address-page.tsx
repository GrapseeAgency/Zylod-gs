'use client'

import React,{useEffect,useState} from 'react'
import {ArrowLeft,Pencil,Plus} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'
import {useAuthStore} from '@/store/auth-store'
import {AccountGate} from '@/components/shared/account-gate'

type Address={id:string;label:string;isDefault:boolean;companyName?:string|null;contactName?:string|null;contactPhone?:string|null;addressLine1:string;addressLine2?:string|null;city:string;district:string;postalCode:string;country:string}

export function ShippingAddressPage({pageParams}: {pageParams?:Record<string,string>}){
  const {navigate,goBack,setCurrentPage,pageParams:storeParams}=useNavigationStore()
  const params=pageParams??storeParams??{}
  const {isAuthenticated}=useAuthStore()
  const [addresses,setAddresses]=useState<Address[]>([]),[selected,setSelected]=useState(''),[loading,setLoading]=useState(true),[needsAuth,setNeedsAuth]=useState(false),[error,setError]=useState('')
  const [retry,setRetry]=useState(0)
  const requested=params.shippingAddressId??''
  useEffect(()=>{
    if(!isAuthenticated){const t=setTimeout(()=>setLoading(false),1500);return()=>clearTimeout(t)}
    const controller=new AbortController()
    setLoading(true);setError('');setNeedsAuth(false)
    void(async()=>{
      try{
        const res=await fetch('/api/addresses',{credentials:'include',signal:controller.signal,cache:'no-store'})
        const json=await res.json().catch(()=>null)
        if(controller.signal.aborted)return
        if(res.status===401){setNeedsAuth(true);return}
        if(!res.ok||!json?.success||!Array.isArray(json.data))throw Error(json?.error||'Could not load your recorded addresses.')
        const list:Address[]=json.data
        setAddresses(list)
        if(requested){
          const exact=list.find(a=>a.id===requested)
          setSelected(exact?.id??'')
          if(!exact)setError('The previously selected address is unavailable. Choose a current address before continuing.')
        }else setSelected((list.find(a=>a.isDefault)??list[0])?.id??'')
      }catch(e){if(!controller.signal.aborted){setAddresses([]);setSelected('');setError(e instanceof Error?e.message:'Could not load your recorded addresses.')}}
      finally{if(!controller.signal.aborted)setLoading(false)}
    })()
    return()=>controller.abort()
  },[isAuthenticated,requested,retry])
  if(needsAuth||(!loading&&!isAuthenticated))return <AccountGate title="Sign in to view your addresses" message="Your address book is tied to your account. Sign in to manage actual delivery addresses."/>
  const selectedAddress=addresses.find(a=>a.id===selected)
  const hasCheckoutSelection=!!params.cartItems!==!!params.productId
  const continueToDelivery=()=>{
    if(!selectedAddress||!hasCheckoutSelection)return
    // Persist the exact selected address in this history entry too; Browser
    // Back restores the buyer's chooser state rather than an initial default.
    const next={...params,shippingAddressId:selectedAddress.id}
    setCurrentPage('shipping-address',next)
    navigate('delivery-method',next)
  }
  return <main className="min-h-screen max-w-2xl mx-auto px-4 md:px-6 py-4 pb-24 md:pb-10 space-y-4">
    <button onClick={goBack} className="min-h-11 px-2 inline-flex gap-2 items-center text-sm font-medium"><ArrowLeft size={18}/> Back</button>
    <header className="flex flex-wrap justify-between items-center gap-3"><div><h1 className="text-xl md:text-2xl font-bold">Shipping address</h1><p className="text-sm text-muted-foreground">{hasCheckoutSelection?'Choose the actual address for the recorded checkout selection.':'Manage your recorded delivery addresses.'}</p></div><Button onClick={()=>navigate('add-address',params)} className="min-h-11 gap-2"><Plus size={16}/> Add address</Button></header>
    {loading?<p role="status" className="text-sm text-muted-foreground">Loading actual addresses…</p>:<>
      {error&&<p role="alert" className="text-sm text-destructive">{error} <button onClick={()=>setRetry(n=>n+1)} className="min-h-11 underline">Retry</button></p>}
      {addresses.length===0&&!error?<p className="text-sm text-muted-foreground">No delivery addresses are recorded. Add an actual address to continue.</p>:<fieldset className="space-y-3"><legend className="sr-only">Choose a recorded address</legend>
        {addresses.map(a=><div key={a.id} className="rounded-xl border border-border bg-card p-4 flex flex-col sm:flex-row items-start gap-3 min-w-0">
          <label className="min-w-0 flex-1 flex gap-3 items-start cursor-pointer"><input type="radio" name="shipping-address" value={a.id} checked={selected===a.id} onChange={()=>setSelected(a.id)} className="shrink-0 mt-1" aria-label={a.label}/>
            <span className="min-w-0 block space-y-1"><span className="block font-semibold break-words">{a.label}{a.isDefault?' · Default':''}</span>{a.companyName&&<span className="block text-sm break-words">{a.companyName}</span>}{a.contactName&&<span className="block text-sm break-words">{a.contactName}</span>}
              <span className="block text-sm break-words">{[a.addressLine1,a.addressLine2,a.city,a.district,a.postalCode,a.country].filter(Boolean).join(', ')}</span>{a.contactPhone&&<span className="block text-sm text-muted-foreground">{a.contactPhone}</span>}
            </span>
          </label>
          <Button variant="outline" className="min-h-11 gap-2 shrink-0" aria-label={'Edit '+a.label} onClick={()=>navigate('edit-address',{...params,...(selectedAddress?{shippingAddressId:selectedAddress.id}:{}),addressId:a.id})}><Pencil size={15}/> Edit</Button>
        </div>)}
      </fieldset>}
      {hasCheckoutSelection?<><p className="text-sm text-muted-foreground">{selectedAddress?'Shipping to '+selectedAddress.label:'Choose a current address.'}</p><Button disabled={!selectedAddress} onClick={continueToDelivery} className="min-h-11 w-full md:w-auto">Continue to delivery and checkout</Button></>:<Button variant="outline" onClick={()=>navigate('cart')} className="min-h-11">Go to cart</Button>}
    </>}
  </main>
}
export default ShippingAddressPage
