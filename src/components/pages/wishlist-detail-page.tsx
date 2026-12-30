'use client'

import React, { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowLeft, ShoppingCart, FolderPlus, Trash2, Package } from 'lucide-react'
import { useNavigationStore } from '@/store/navigation-store'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { formatSettlementBdt, purchasableUnitLabel } from '@/lib/settlement-display'
import type { CatalogCardTerms } from '@/lib/search-listing-terms'

interface WishlistItemDetails {
  id: string
  note: string | null
  product: {
    id: string
    name: string
    basePrice: number
    moq: number
    unit:string
    bundleSize:number|null
    isApproved:boolean
    isActive:boolean
    purchaseTerms:CatalogCardTerms|null
    // t229g IMAGE FIX: /api/wishlist image rows are Prisma ProductImage
    // rows — `imageUrl`, never `url` (the old shape always fell back to the
    // placeholder). Both shapes accepted.
    images: Array<{ url?: string; imageUrl?: string }>
    supplier: {
      id: string
      companyName: string
      verificationStatus: string
    }
  }
}

export function WishlistDetailPage() {
  const { pageParams, goBack, navigate } = useNavigationStore()
  const itemId = pageParams?.itemId

  const [item, setItem] = useState<WishlistItemDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [note, setNote] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [message,setMessage]=useState('')
  const [retry,setRetry]=useState(0)
  const [loadIssue,setLoadIssue]=useState('')
  const [collectionName,setCollectionName]=useState('')
  const [making,setMaking]=useState(false)
  const [collectionOpen,setCollectionOpen]=useState(false)

  useEffect(() => {
    const control=new AbortController()
    setLoading(true);setLoadIssue('');setItem(null);setNote('');setMessage('');setCollectionOpen(false);setCollectionName('')
    if(!itemId){setLoadIssue('No saved item was selected.');setLoading(false);return}
    const fetchItem = async () => {
      try {
        const res=await fetch('/api/wishlist/'+encodeURIComponent(itemId),{signal:control.signal,credentials:'include'})
        if(!res.ok)throw Error(res.status===404?'This item is no longer saved.':res.status===401?'Sign in to see this saved item.':'Could not load this item. Please retry.')
        const json = await res.json()
        if (json.success) {
          const d = json.data
          // t229g: normalize image rows (imageUrl → url) once, at the boundary.
          if (d?.product && Array.isArray(d.product.images)) {
            d.product.images = d.product.images.map((img: { url?: string; imageUrl?: string }) => ({
              url: img.url ?? img.imageUrl ?? '',
            })).filter((img: { url: string }) => img.url.length > 0)
          }
          setItem(d)
          setNote(d.note || '')
        }
      } catch(err) {
        if(!control.signal.aborted)setLoadIssue(err instanceof Error?err.message:'Could not load this item. Please retry.')
      } finally {
        if(!control.signal.aborted)setLoading(false)
      }
    }
    void fetchItem()
    return ()=>control.abort()
  }, [itemId,retry])

  const handleSaveNote = async () => {
    setSavingNote(true)
    try {
      const response=await fetch(`/api/wishlist/${itemId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note })
      })
      if(!response.ok)throw Error('note')
      setItem(current=>current?{...current,note}:current);setMessage('Note saved.')
    } catch {
      setMessage('Your note was not saved. Try again.')
    } finally {
      setSavingNote(false)
    }
  }

  const handleRemove = async () => {
    if (!confirm('Remove from wishlist?')) return
    try {
      const response=await fetch(`/api/wishlist/${itemId}`, { method: 'DELETE' })
      if(!response.ok)throw Error('delete')
      goBack()
    } catch {
      setMessage('Could not remove this item. Try again.')
    }
  }

  const createCollection=async()=>{
    if(!item||!collectionName.trim()||making)return
    setMaking(true);setMessage('')
    try{
      // Create an explicitly requested private copy; do not include the personal note.
      const response=await fetch('/api/collections',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:collectionName.trim(),privacy:'PRIVATE',productIds:[item.product.id]})})
      const out=await response.json()
      if(!response.ok||!out.success||!out.data?.id)throw Error('collection')
      navigate('collection-detail',{collectionId:out.data.id})
    }catch{setMessage('Could not confirm the collection. Check your collections before trying again.')}
    finally{setMaking(false)}
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <header className="md:hidden bg-white dark:bg-gray-900 h-14 border-b flex items-center px-4">
          <Skeleton className="w-8 h-8 rounded-full" />
        </header>
        <Skeleton className="w-full aspect-square" />
        <div className="p-4 space-y-4">
          <Skeleton className="w-3/4 h-6" />
          <Skeleton className="w-1/2 h-4" />
          <Skeleton className="w-full h-32" />
        </div>
      </div>
    )
  }

  if (!item) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4">
        <p className="text-gray-500 dark:text-gray-400 dark:text-gray-500 mb-4">{loadIssue || 'Item unavailable.'}</p>
        {itemId&&<Button variant="outline" onClick={()=>setRetry(n=>n+1)}>Retry</Button>}
        <Button onClick={() => goBack()}>Go Back</Button>
      </div>
    )
  }

  return (
    <motion.div 
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: .15 }}
      className="mx-auto min-h-screen max-w-2xl bg-gray-50 dark:bg-gray-950 flex flex-col pb-24 md:pb-10"
    >
      <header className="sticky top-0 z-20 flex min-h-14 items-center bg-white px-4 py-2 shadow-sm dark:bg-gray-900">
        <button onClick={() => goBack()} aria-label="Go back" className="p-2 -ml-2 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 mr-2">
          <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
        </button>
        <h1 className="text-base font-semibold flex-1 truncate">Wishlist Item</h1>
      </header>

      <div className="bg-white dark:bg-gray-900 border-b">
        <div className="relative flex aspect-video items-center justify-center bg-gray-100 dark:bg-gray-900">
          {item.product.images[0]?.url?<img src={item.product.images[0].url} alt={item.product.name} className="h-full w-full object-contain"/>:<Package aria-hidden="true" className="size-16 text-muted-foreground"/>}
        </div>
        <div className="p-4">
          <div className="flex items-start justify-between mb-2">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 leading-tight">{item.product.name}</h2>
          </div>
          <div className="mb-4 space-y-1">
            {item.product.purchaseTerms?.available && item.product.purchaseTerms.min!=null && item.product.purchaseTerms.max!=null ?
              <><p className="font-bold text-primary">{formatSettlementBdt(item.product.purchaseTerms.min)}{item.product.purchaseTerms.min!==item.product.purchaseTerms.max?'–'+formatSettlementBdt(item.product.purchaseTerms.max):''} / {purchasableUnitLabel(item.product.unit,item.product.bundleSize)}</p>
                <p className="text-sm">Minimum {item.product.moq} {purchasableUnitLabel(item.product.unit,item.product.bundleSize)}{item.product.purchaseTerms.goods!==null?' · '+formatSettlementBdt(item.product.purchaseTerms.goods)+' before delivery':''}</p></> : <p>Minimum unavailable</p>}
          </div>
          <div className="flex items-center text-sm text-gray-600 dark:text-gray-400 dark:text-gray-500 bg-gray-50 dark:bg-gray-950 p-2 rounded-lg">
            <span className="font-medium mr-2">Supplier:</span> 
            {item.product.supplier.companyName}
            {item.product.supplier.verificationStatus==='approved' && (
              <span className="ml-2 text-primary bg-primary/5 px-1.5 py-0.5 rounded text-[10px] font-bold">VERIFIED</span>
            )}
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Note Section */}
        <div className="bg-white dark:bg-gray-900 p-4 rounded-xl shadow-sm border border-gray-100 dark:border-gray-800">
          <h3 className="text-sm font-semibold mb-2">Personal Note</h3>
          <p role="status" aria-live="polite">{message}</p>
          <Textarea aria-label="Personal note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add details like required size, color, or target price..."
            className="w-full text-sm resize-none mb-2 bg-gray-50 dark:bg-gray-950 border-gray-200 dark:border-gray-800 h-24"
          />
          <div className="flex justify-end">
            <Button 
              size="sm" 
              variant="secondary"
              onClick={handleSaveNote}
              disabled={savingNote || note === (item.note || '')}
              className="rounded-full h-8 px-4 text-xs font-medium"
            >
              {savingNote ? 'Saving...' : 'Save Note'}
            </Button>
          </div>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-3">
          <Button 
            disabled={!item.product.isActive||!item.product.isApproved} onClick={()=>navigate('product-detail',{productId:item.product.id})}
            className="bg-primary hover:bg-primary/90 text-white rounded-xl min-h-12 h-auto min-w-0 whitespace-normal flex items-center justify-center gap-2"
          >
            <ShoppingCart className="w-4 h-4" /> View buying options
          </Button>
          <Button 
            variant="outline"
            disabled={!item.product.isActive||!item.product.isApproved} onClick={()=>setCollectionOpen(v=>!v)}
            className="bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800 text-gray-800 dark:text-gray-200 rounded-xl h-12 flex items-center justify-center gap-2"
          >
            <FolderPlus className="w-4 h-4" /> Create private collection
          </Button>
        </div>

        {collectionOpen&&<div className="space-y-2 rounded-xl border bg-card p-4">
          <label className="block font-medium" htmlFor="new-private-collection">Private collection name</label>
          <input id="new-private-collection" className="min-h-11 w-full rounded border bg-background px-3" maxLength={50} value={collectionName} onChange={e=>setCollectionName(e.target.value)}/>
          <p className="text-sm text-muted-foreground">This saves the product in a new private collection. Your wishlist and personal note stay here.</p>
          <Button disabled={!collectionName.trim()||making} onClick={()=>void createCollection()}>Create collection</Button>
          <Button variant="ghost" onClick={()=>navigate('collections')}>View my collections</Button>
        </div>}
        <Button 
          variant="ghost"
          onClick={handleRemove}
          className="w-full text-red-500 hover:bg-red-50 hover:text-red-600 h-12 rounded-xl mt-2"
        >
          <Trash2 className="w-4 h-4 mr-2" /> Remove from Wishlist
        </Button>
      </div>
    </motion.div>
  )
}

export default WishlistDetailPage
