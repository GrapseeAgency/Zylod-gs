import { NextRequest,NextResponse } from 'next/server'
import { explicitWholesaleHundredths } from '@/lib/explicit-wholesale-decimal'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'
import { isCheckoutBusy } from '@/lib/checkout-write'
import { lookupQuickOrderSku } from '@/lib/quick-order-sku'

/** Read-only, exact SKU lookup for reviewed wholesale cart selections. */
export async function GET(request:NextRequest){
  const rate=checkRateLimit(request,'catalog-exact-sku',120,60000)
  if(!rate.ok)return rateLimitResponse(rate)
  const q=request.nextUrl.searchParams,sku=q.get('sku')?.trim(),raw=q.get('quantity')
  if(!sku||sku.length>100)return NextResponse.json({error:'Enter a catalog SKU of 1 to 100 characters.'},{status:400})
  const hundredths=raw===null?null:explicitWholesaleHundredths(raw,10000)
  if(raw!==null&&(!hundredths||hundredths<=0))return NextResponse.json({error:'Enter a positive quantity up to 10,000, with no more than two decimal places.'},{status:400})
  const productId=q.get('productId'),variantId=q.get('variantId'),supplierId=q.get('supplierId'),page=q.get('page')??'1'
  if([productId,variantId,supplierId].some(v=>v!==null&&(!v.trim()||v.length>120))||(variantId&&!productId)||!/^([1-9][0-9]{0,3})$/.test(page))return NextResponse.json({error:'Invalid catalog selection or page.'},{status:400})
  try{
    const data=await lookupQuickOrderSku({sku,quantity:hundredths===null?null:hundredths/100,productId,variantId,supplierId,page:Number(page)})
    if(!data)return NextResponse.json({error:'No listed product or variant matches this exact SKU and selection.'},{status:404})
    return NextResponse.json({success:true,data},{headers:{'Cache-Control':'no-store'}})
  }catch(e){
    if(isCheckoutBusy(e))return NextResponse.json({error:'Catalog temporarily busy. Retry this lookup.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Exact catalog SKU lookup failed:',e)
    return NextResponse.json({error:'Catalog lookup unavailable.'},{status:500})
  }
}
