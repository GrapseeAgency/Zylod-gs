import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {requireUserType} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {isReviewedOrdinaryUnitPrice,matchesReviewedOrdinaryPriceDigits} from '@/lib/ordinary-price-precondition'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {readPurchaseInputJson} from '@/lib/purchase-input-json'
import {PricingError} from '@/lib/wholesale-pricing'
import {CartReviewError,quantityQuote,fileQuantity,historicalQty,type QtyIntent} from '@/lib/cart-quantity-review'

type Context={params:Promise<{itemId:string}>}
const headers={'Cache-Control':'private, no-store'}
async function user(request:NextRequest){const a=await requireUserType(request,['buyer']);if(!a.authenticated||!a.user)throw new CartReviewError(401,'sign_in_required','Buyer sign-in required.');return a.user.id}
function problem(e:unknown){if(e instanceof CartReviewError||e instanceof PricingError)return NextResponse.json({error:e.message,code:e.code},{status:e.status,headers})
 if(isCheckoutBusy(e))return NextResponse.json({error:'The cart is temporarily busy. Check the original receipt before retrying.',code:'cart_busy'},{status:503,headers:{...headers,'Retry-After':'2'}})
 console.error('Cart quantity filing failed:',e instanceof Error?e.name:'unknown error');return NextResponse.json({error:'Unable to access the cart quantity.'},{status:500,headers})}
const qty=(raw:unknown)=>{const v=exactPurchaseQuantity(raw);if(v===null||v>10000)throw new CartReviewError(400,'invalid_quantity','Use a positive quantity in hundredths, at most 10,000.');return v}
export async function GET(request:NextRequest,ctx:Context){try{
 const buyer=await user(request),{itemId}=await ctx.params,limit=checkRateLimit(request,'cart-quantity-review',120,60_000);if(!limit.ok)return rateLimitResponse(limit)
 const quantity=qty(request.nextUrl.searchParams.get('quantity'))
 const data=await db.$transaction(tx=>quantityQuote(tx,buyer,itemId,quantity))
 return NextResponse.json({success:true,data},{headers})
 }catch(e){return problem(e)}}
export async function POST(request:NextRequest,ctx:Context){try{
 const buyer=await user(request),{itemId}=await ctx.params,key=request.headers.get('Idempotency-Key')
 if(!key||!/^[A-Za-z0-9._:-]{1,128}$/.test(key))throw new CartReviewError(400,'invalid_filing','An original cart edit key is required.')
 const parsed=await readPurchaseInputJson(request).catch(()=>null),b=parsed?.body
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).some(k=>!['expectedLineRevision','expectedQuantity','quantity','expectedUnitPrice','currency','recoverOnly'].includes(k))
   ||typeof b.expectedLineRevision!=='string'||!/^cart1:[0-9a-f]{64}$/.test(b.expectedLineRevision)||typeof b.expectedQuantity!=='string'
   ||b.currency!=='BDT'||!isReviewedOrdinaryUnitPrice(b.expectedUnitPrice)||!matchesReviewedOrdinaryPriceDigits(parsed?.expectedUnitPrice,b.expectedUnitPrice)
   ||('recoverOnly' in b&&typeof b.recoverOnly!=='boolean'))throw new CartReviewError(400,'invalid_filing','Review the exact cart line, original quantity and target BDT unit price.')
 const intent:QtyIntent={itemId,expectedLineRevision:b.expectedLineRevision,expectedQuantity:qty(b.expectedQuantity),quantity:qty(parsed?.quantity),currency:'BDT',expectedUnitPrice:b.expectedUnitPrice}
 const readLimit=checkRateLimit(request,'cart-quantity-receipt',120,60_000);if(!readLimit.ok)return rateLimitResponse(readLimit)
 const receipt=await historicalQty(buyer,key,intent)
 if(receipt)return NextResponse.json({success:true,data:receipt,replayed:true},{headers})
 if(b.recoverOnly)throw new CartReviewError(409,'filing_not_found','No receipt exists for this quantity change.')
 const limit=checkRateLimit(request,'cart-quantity-write',60,60_000);if(!limit.ok)return rateLimitResponse(limit)
 try{const result=await checkoutTransaction(true,tx=>fileQuantity(tx,buyer,key,intent));return NextResponse.json({success:true,...result},{headers})}
 catch(e){if(isCheckoutBusy(e)||(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')){const saved=await historicalQty(buyer,key,intent);if(saved)return NextResponse.json({success:true,data:saved,replayed:true},{headers})}throw e}
 }catch(e){return problem(e)}}
