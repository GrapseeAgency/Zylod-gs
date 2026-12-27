import {exactPurchaseQuantity,purchaseQuantityMessage} from '@/lib/purchase-quantity'

/** Client validation mirrors the existing purchase quantity wire contract.
 * A typed value is never repaired into a different quantity on blur. */
export function purchaseDraftIssue(raw:unknown,moq:number,maxOrderQty:number|null|undefined,available?:number):string|null{
  const value=exactPurchaseQuantity(raw)
  if(value===null)return purchaseQuantityMessage
  if(value<moq)return 'Quantity is below the minimum order.'
  if(value>Math.min(maxOrderQty??10000,10000))return 'Quantity exceeds the maximum order.'
  if(available!==undefined&&value>available)return 'Quantity exceeds available stock.'
  return null
}

export function formatPurchaseDisplay(amountBdt:number,currency:{code:string;symbol:string;rate:number}):string{
  const amount=amountBdt*currency.rate
  if(!Number.isFinite(amount))return '—'
  return currency.symbol+amount.toLocaleString(currency.code==='BDT'?'en-BD':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
}

/** Keep the hundredth increment exact and never derive a purchase from an
 * invalid draft. Bounds are enforced separately using actual listing terms. */
export function stepPurchaseQuantity(value:number,step:number):number {
  return (Math.round(value*100)+Math.round(step*100))/100
}
