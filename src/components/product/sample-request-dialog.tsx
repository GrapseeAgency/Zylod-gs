'use client'

/**
 * SampleRequestDialog — the buyer-facing entry to the sample rail (Task 90):
 * "try one before the bulk carton". Posts the REAL POST /api/samples with a
 * quantity and (optionally) one of the buyer's real address-book rows; the
 * server snapshots the address at creation (Task 87's lesson) and wakes the
 * supplier durably + live. Every non-happy path surfaces the server's verbatim
 * error (404 product, 409 duplicate active sample, 400 foreign address) —
 * the dialog never invents success.
 */

import { useEffect, useState } from 'react'
import {useWebLocale} from '@/lib/web-locale'
import {exactPurchaseQuantity,purchaseQuantityMessage} from '@/lib/purchase-quantity'
import {isUsableReviewedPurchaseBasis,reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'
import {useServiceRequestAttempt,ServiceAttemptReview,ServiceReceiptPanel,serviceReceiptFromResponse,type ServiceAttempt,type RecordedServiceReceipt} from '@/components/shared/service-request-attempt'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PackageOpen, Loader2 } from 'lucide-react'
import { useAuthStore } from '@/store/auth-store'
import { useNavigationStore } from '@/store/navigation-store'

interface AddressRow {
  id: string
  label: string
  contactName: string | null
  addressLine1: string
  city: string
  postalCode: string | null
  isDefault: boolean
}

type SampleRequestDialogProps={
  open: boolean
  onOpenChange: (v: boolean) => void
  productId: string
  productName: string
  unit: string
  moq: number
  bundleSize?:number|null
  variants?:{id:string;variantName:string;variantValue:string;sku?:string|null}[]
  selectedVariantId?:string|null
}

export function SampleRequestDialog(props:SampleRequestDialogProps){
  const owner=useAuthStore(s=>s.user?.userType==='buyer'?s.user.id:null)
  return <SampleRequestDialogContent key={String(owner)+':'+props.productId} {...props} owner={owner}/>
}

function SampleRequestDialogContent({
  open,
  onOpenChange,
  productId,
  productName,
  unit,
  moq,
  bundleSize,
  variants=[],
  selectedVariantId,
  owner,
}:SampleRequestDialogProps&{owner:string|null}) {
  const {t}=useWebLocale()
  const navigate = useNavigationStore((s) => s.navigate)
  const [quantityText,setQuantityText]=useState("1")
  const quantity=exactPurchaseQuantity(quantityText)
  const validQuantity=quantity!==null&&quantity>=1&&quantity<=100
  const [variantId,setVariantId]=useState("")
  const basis={unit,bundleSize}
  const basisUsable=isUsableReviewedPurchaseBasis(basis)
  const purchasingUnit=t(reviewedPurchaseUnitLabel(basis))
  const isBuyer=!!owner
  const recovery=useServiceRequestAttempt(owner,'sample',productId)
  const [receipt,setReceipt]=useState<RecordedServiceReceipt|null>(null)
  const [addresses, setAddresses] = useState<AddressRow[]>([])
  const [addressId, setAddressId] = useState('')
  const [loadingAddresses, setLoadingAddresses] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [addressError,setAddressError]=useState('')
  const [existingSampleId,setExistingSampleId]=useState<string|null>(null)


  useEffect(()=>{
    if(!open)return
    setError('');setAddressError('');setQuantityText('1');setExistingSampleId(null);setReceipt(null)
    // Only the actual PDP option chosen by the buyer can be preselected.
    setVariantId(selectedVariantId&&variants.some(v=>v.id===selectedVariantId)?selectedVariantId:'')
    setAddresses([]);setAddressId('')
    if(!isBuyer)return
    const controller=new AbortController();setLoadingAddresses(true)
    fetch('/api/addresses',{credentials:'include',signal:controller.signal})
      .then(async res=>{
        const j=await res.json().catch(()=>null)
        if(!res.ok||!j?.success)throw Error(j?.error||'Could not load addresses.')
        if(controller.signal.aborted)return
        const rows:AddressRow[]=Array.isArray(j.data)?j.data:Array.isArray(j.data?.addresses)?j.data.addresses:[]
        setAddresses(rows)
        const def=rows.find(a=>a.isDefault)??rows[0]
        if(def)setAddressId(def.id)
      }).catch(e=>{if(!controller.signal.aborted)setAddressError(e instanceof Error?e.message:'Could not load addresses.')})
      .finally(()=>{if(!controller.signal.aborted)setLoadingAddresses(false)})
    return()=>controller.abort()
  // Opened dialog preserves the buyer's explicit choice thereafter.
  },[open,productId,owner,selectedVariantId,isBuyer])

  const send=async(attempt:ServiceAttempt)=>{
    setError('');setExistingSampleId(null);setSubmitting(true)
    try{
      const res=await fetch('/api/samples',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json','Idempotency-Key':attempt.key},body:JSON.stringify(attempt.payload)})
      const json=await res.json().catch(()=>null)
      const actual=res.ok?serviceReceiptFromResponse(json,'sample'):null
      if(actual)recovery.clear(attempt.key)
      if(!recovery.isCurrent())return
      if(actual){setReceipt(actual);return}
      const details=json?.details?Object.values(json.details).flat().join(' '):''
      setError((json?.error||t('Could not verify the request response. Recover the exact earlier request.'))+(details?' — '+details:''))
      if(res.status===409&&typeof json?.sampleId==='string')setExistingSampleId(json.sampleId)
    }catch{
      if(recovery.isCurrent())setError(t('Could not verify the request response. Recover the exact earlier request.'))
    }finally{if(recovery.isCurrent())setSubmitting(false)}
  }
  const submit=()=>{
    if(!validQuantity||quantity===null||!isBuyer||!basisUsable||loadingAddresses||recovery.attempt||recovery.needsReview||!recovery.ready)return
    const variant=variants.find(v=>v.id===variantId)
    const address=addresses.find(a=>a.id===addressId)
    if((variantId&&!variant)||(addressId&&!address)){setError(t('Review the current option and address before requesting.'));return}
    const body={productId,quantity,...(variantId?{variantId}:{}),...(addressId?{shippingAddressId:addressId}:{})}
    const attempt=recovery.reserve(body,[
      {label:'Product',value:productName},
      {label:'Quantity',value:quantity+' '+purchasingUnit},
      {label:'Requested product option',value:variant?variant.variantName+': '+variant.variantValue+(variant.sku?' · '+variant.sku:''):t('Listing-level request (supplier to confirm option)')},
      {label:'Ship to',value:address?address.label+' — '+address.addressLine1+', '+address.city:t('No address attached — agree delivery separately')},
    ])
    if(attempt)void send(attempt)
  }
  const discard=()=>{
    recovery.discard();setError('');setExistingSampleId(null);setReceipt(null)
    setQuantityText('1')
    setVariantId(selectedVariantId&&variants.some(v=>v.id===selectedVariantId)?selectedVariantId:'')
    setAddressId(addresses.find(a=>a.isDefault)?.id??addresses[0]?.id??'')
  }

  return (
    <Dialog open={open} onOpenChange={next=>{if(!submitting)onOpenChange(next)}}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackageOpen className="h-5 w-5 text-primary" /> {t("Request a sample")}
          </DialogTitle>
          <DialogDescription>
            <span className="font-medium break-words">{productName}</span> · {purchasingUnit}. {t("A sample request is not an order, payment or confirmed delivery. Agree sample and delivery terms with the supplier.")}
          </DialogDescription>
        </DialogHeader>
        {isBuyer ? (
          <div className="grid gap-3">
            {receipt?<ServiceReceiptPanel receipt={receipt}/>:recovery.attempt?<ServiceAttemptReview attempt={recovery.attempt} storageError={recovery.storageError}/>:recovery.needsReview?<p role="alert" className="text-sm text-destructive">{t('Earlier recovery details cannot be read. Check request history before you explicitly start another.')}</p>:!basisUsable?<p role="alert" className="text-sm text-destructive">{t('Recorded purchase basis is unavailable. A new sample request cannot be made.')}</p>:<>
            {recovery.storageError&&<p role="status" className="text-sm text-muted-foreground">{t('Could not save recovery details for a reload. Keep this page open to retry.')}</p>}
            <div className="grid gap-1.5">
              <Label htmlFor="sample-qty">{t('Quantity')} ({purchasingUnit})</Label>
              <Input id="sample-qty" inputMode="decimal" value={quantityText} onChange={e=>setQuantityText(e.target.value)} className="min-h-11" aria-invalid={!validQuantity} aria-describedby="sample-qty-hint"/>
              <p id="sample-qty-hint" className="text-xs text-muted-foreground">{t('Bulk MOQ')}: {moq} {purchasingUnit}. {t('Request 1–100 purchasing units with up to two exact decimal places.')}</p>
              {!validQuantity&&<p role="alert" className="text-xs text-destructive">{t(quantity===null?purchaseQuantityMessage:'Sample quantity must be between 1 and 100.')}</p>}
            </div>
            {variants.length>0&&<div className="grid gap-1.5">
              <Label htmlFor="sample-variant">{t('Requested product option')}</Label>
              <select id="sample-variant" value={variantId} onChange={e=>setVariantId(e.target.value)} className="min-h-11 rounded-md border border-input bg-background px-3 text-sm w-full">
                <option value="">{t('Listing-level request (supplier to confirm option)')}</option>
                {variants.map(v=><option key={v.id} value={v.id}>{v.variantName}: {v.variantValue}{v.sku?' · '+v.sku:''}</option>)}
              </select>
            </div>}
            <div className="grid gap-1.5">
              <Label htmlFor="sample-addr">{t('Ship to')}</Label>
              {loadingAddresses?<p role="status" className="text-xs text-muted-foreground">{t('Loading addresses…')}</p>:<>
                {addressError&&<p role="alert" className="text-xs text-destructive break-words">{addressError}</p>}
                <select id="sample-addr" value={addressId} onChange={e=>setAddressId(e.target.value)} className="min-h-11 rounded-md border border-input bg-background px-3 text-sm w-full">
                  <option value="">{t('No address attached — agree delivery separately')}</option>
                  {addresses.map(a=><option key={a.id} value={a.id}>{a.label}{a.isDefault?' (default)':''} — {a.addressLine1}, {a.city}</option>)}
                </select>
                <p className="text-xs text-muted-foreground">{t('The selected address is recorded at request time.')}</p>
              </>}
            </div>
            </>}
            {error&&<p className="text-sm text-destructive break-words" role="alert">{error}</p>}
            {(receipt||recovery.attempt||existingSampleId||recovery.needsReview)&&<Button type="button" variant="outline" className="min-h-11" disabled={submitting} onClick={()=>{onOpenChange(false);const id=receipt?.id??existingSampleId;navigate('my-samples',id?{sampleId:id}:{})}}>{t(receipt?'View recorded sample':existingSampleId?'View existing sample':'Review My Samples')}</Button>}
            {!receipt&&(recovery.attempt||recovery.needsReview)&&<Button type="button" variant="ghost" className="min-h-11 whitespace-normal h-auto" disabled={submitting} onClick={discard}>{t('Start a new request instead')}</Button>}
          </div>
        ) : (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {t("Sign in as a buyer to request samples.")}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" className="min-h-11" disabled={submitting} onClick={()=>onOpenChange(false)}>{t(receipt?'Close':'Cancel')}</Button>
          {!receipt&&<Button onClick={()=>recovery.attempt?void send(recovery.attempt):submit()} className="min-h-11 whitespace-normal h-auto" disabled={submitting||!isBuyer||!recovery.ready||recovery.needsReview||(!recovery.attempt&&(!basisUsable||!validQuantity||loadingAddresses))}>
            {submitting?<><Loader2 className="h-4 w-4 mr-1.5 animate-spin"/>{t("Requesting…")}</>:t(recovery.attempt?'Recover previous request':'Request sample')}
          </Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
