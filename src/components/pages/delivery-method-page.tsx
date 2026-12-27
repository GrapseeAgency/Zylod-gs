'use client'

import { useEffect } from 'react'
import { useNavigationStore } from '@/store/navigation-store'

// Legacy deep links must not auto-select generic directory transport or
// guess an order intent. Replace this history entry with the actual
// canonical checkout ID so its own navigation and locale contract apply.
export function DeliveryMethodPage({pageParams}: {pageParams?:Record<string,string>}) {
  const {currentPage,pageParams:stored,navigate,setCurrentPage}=useNavigationStore()
  const params=pageParams??stored??{}
  const conflicting=!!params.cartItems && !!params.productId
  useEffect(()=>{
    if(!conflicting&&currentPage==='delivery-method')setCurrentPage(params.productId?'buy-now':'checkout',params)
  },[setCurrentPage,currentPage,conflicting,params])
  if(conflicting)return <main className="max-w-lg mx-auto p-6 space-y-4"><h1 className="text-lg font-semibold">Review your checkout selection</h1><p>This link contains both a cart selection and a direct product. Open the actual cart or product to choose one purchase.</p><button className="min-h-11 px-4 border border-border rounded-lg" onClick={()=>navigate('cart')}>Go to cart</button></main>
  return <p role="status" className="p-4 text-sm text-muted-foreground">Opening the recorded checkout selection…</p>
}
export default DeliveryMethodPage
