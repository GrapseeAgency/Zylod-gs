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
import {purchasableUnitLabel} from '@/lib/settlement-display'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toast } from 'sonner'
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

export function SampleRequestDialog({
  open,
  onOpenChange,
  productId,
  productName,
  unit,
  moq,
  bundleSize,
  variants=[],
  selectedVariantId,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  productId: string
  productName: string
  unit: string
  moq: number
  bundleSize?:number|null
  variants?:{id:string;variantName:string;variantValue:string;sku?:string|null}[]
  selectedVariantId?:string|null
}) {
  const {t}=useWebLocale()
  const navigate = useNavigationStore((s) => s.navigate)
  const user = useAuthStore((s) => s.user)
  const [quantityText,setQuantityText]=useState("1")
  const quantity=exactPurchaseQuantity(quantityText)
  const validQuantity=quantity!==null&&quantity>=1&&quantity<=100
  const [variantId,setVariantId]=useState("")
  const purchasingUnit=purchasableUnitLabel(unit,bundleSize)
  const isBuyer=user?.userType==="buyer"
  const [addresses, setAddresses] = useState<AddressRow[]>([])
  const [addressId, setAddressId] = useState('')
  const [loadingAddresses, setLoadingAddresses] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [addressError,setAddressError]=useState('')
  const [existingSampleId,setExistingSampleId]=useState<string|null>(null)
  const [uncertain,setUncertain]=useState(false)

  useEffect(()=>{
    if(!open)return
    setError('');setAddressError('');setQuantityText('1');setExistingSampleId(null);setUncertain(false)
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
  },[open,productId,user?.id,selectedVariantId,isBuyer])

  const submit = async () => {
    if(!validQuantity||quantity===null||!isBuyer)return
    setError('');setExistingSampleId(null);setUncertain(false)
    setSubmitting(true)
    try {
      const body: Record<string, unknown> = { productId, quantity }
      if (addressId) body.shippingAddressId = addressId
      if(variantId)body.variantId=variantId
      const res = await fetch('/api/samples', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success) {
        const details = json?.details ? Object.values(json.details).flat().join(' ') : ''
        setError((json?.error || `Failed to request sample (HTTP ${res.status})`) + (details ? ` — ${details}` : ''))
        if(res.status===409&&typeof json?.sampleId==='string')setExistingSampleId(json.sampleId)
        else if(res.status>=500)setUncertain(true)
        return
      }
      toast.success(t('Sample request recorded'),{description:t('No order, payment or delivery booking was made.')})
      onOpenChange(false)
      navigate('my-samples')
    } catch {
      setError(t('Sample request not confirmed. Review My Samples before requesting again.'));setUncertain(true)
    } finally {
      setSubmitting(false)
    }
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
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            {(existingSampleId||uncertain)&&<Button type="button" variant="outline" className="min-h-11" onClick={()=>{onOpenChange(false);navigate('my-samples',existingSampleId?{sampleId:existingSampleId}:{})}}>{t(existingSampleId?"View existing sample":"Review My Samples")}</Button>}
          </div>
        ) : (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {t("Sign in as a buyer to request samples.")}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" className="min-h-11" disabled={submitting} onClick={() => onOpenChange(false)}>{t("Cancel")}</Button>
          <Button onClick={() => void submit()} className="min-h-11" disabled={submitting||!isBuyer||!validQuantity||loadingAddresses}>
            {submitting ? <><Loader2 className="h-4 w-4 mr-1.5 animate-spin" />{t("Requesting…")}</> : t('Request sample')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
