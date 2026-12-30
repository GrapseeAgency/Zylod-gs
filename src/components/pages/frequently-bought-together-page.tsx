'use client'

import {BulkOrderFormPage} from './bulk-order-form-page'
import {Button} from '@/components/ui/button'
import {useNavigationStore} from '@/store/navigation-store'

// Use the same exact-quantity, explicit-option, idempotent worksheet as ordinary
// wholesale procurement; only its initial catalog is scoped to the source listing.
export function FrequentlyBoughtTogetherPage({pageParams}:{pageParams?:Record<string,string>}) {
  const {navigate,pageParams:current}=useNavigationStore()
  const params=pageParams??current??{}, id=params.productId||params.id
  if(!id)return <main className="mx-auto max-w-xl space-y-4 px-4 py-10">
    <h1 className="text-xl font-bold">Choose a product first</h1>
    <p>Open a product to see related wholesale listings from its supplier or category.</p>
    <Button onClick={()=>navigate('product-catalog')}>Browse products</Button>
  </main>
  return <BulkOrderFormPage key={id} relatedProductId={id}/>
}
export default FrequentlyBoughtTogetherPage
