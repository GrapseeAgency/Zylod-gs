'use client'

import { useNavigationStore } from '@/store/navigation-store'
import { Button } from '@/components/ui/button'
import { ArrowLeft, Info } from 'lucide-react'

export function OfferUnavailablePanel({title,message,orderRelated=false}:{title:string;message:string;orderRelated?:boolean}) {
  const {navigate,goBack}=useNavigationStore()
  return <main className="max-w-2xl mx-auto px-4 py-6 space-y-4">
    <Button variant="ghost" onClick={goBack}><ArrowLeft className="h-4 w-4 mr-2" /> Back</Button>
    <div className="rounded-2xl border bg-card p-5 space-y-3">
      <Info className="w-6 h-6 text-muted-foreground" />
      <h1 className="font-bold text-xl">{title}</h1>
      <p className="text-sm text-muted-foreground leading-relaxed">{message}</p>
      <div className="flex flex-wrap gap-2">
        {orderRelated && <Button variant="outline" onClick={()=>navigate('orders')}>My orders</Button>}
        <Button onClick={()=>navigate('help-center')}>Help & support</Button>
      </div>
    </div>
  </main>
}
