import {savedProduct,projectSaved} from '@/lib/saved-product-projection'
import {checkoutTransaction} from '@/lib/checkout-write'
import {readPurchaseInputJson} from '@/lib/purchase-input-json'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {SavedCartError} from '@/lib/saved-cart-transfer'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id

    const q=request.nextUrl.searchParams,raw=q.get('limit'),before=q.get('before'),cursor=q.get('cursor')
    const bounded=raw!==null||before!==null||cursor!==null
    const limit=raw===null?20:Number(raw),when=before?new Date(before):null
    if(bounded&&(!Number.isSafeInteger(limit)||limit<1||limit>50||(before===null)!==(cursor===null)||(cursor!==null&&(!cursor.trim()||cursor.length>160||!when||!Number.isFinite(when.getTime())))))
      return NextResponse.json({error:'Use 1–50 items and a complete saved-list position.'},{status:400})
    const where={userId,...(when&&cursor?{OR:[{createdAt:{lt:when}},{createdAt:when,id:{lt:cursor}}]}:{})}
    const items=await db.savedForLater.findMany({where,include:{product:savedProduct},orderBy:[{createdAt:'desc'},{id:'desc'}],...(bounded?{take:limit+1}:{})})
    const more=bounded&&items.length>limit;if(more)items.pop()
    const last=items.at(-1)
    return NextResponse.json({success:true,data:items.map(projectSaved),meta:{count:items.length,...(bounded?{hasMore:more,
      nextCursor:more&&last?last.id:null,nextBefore:more&&last?last.createdAt.toISOString():null}:{})}})
  } catch (error) {
    console.error('SaveForLater GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'save-for-later-write', 30, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const userId = auth.user.id
    const input=await readPurchaseInputJson(request).catch(()=>null),body=input?.body
    if(!body||typeof body.productId!=='string'||!body.productId.trim()||
      (body.variantId!=null&&(typeof body.variantId!=='string'||!body.variantId.trim()))||
      (body.movedFrom!==undefined&&typeof body.movedFrom!=='string')) {
      return NextResponse.json({error:'Enter a valid product and optional exact option.'},{status:400})
    }
    const productId=body.productId.trim(),hasVariant=Object.prototype.hasOwnProperty.call(body,'variantId'),hasQuantity=Object.prototype.hasOwnProperty.call(body,'quantity')
    const requested=hasQuantity?exactPurchaseQuantity(input?.quantity):undefined
    if(hasQuantity&&requested==null)return NextResponse.json({error:'Enter a positive saved quantity with up to two decimal places.'},{status:400})
    const item=await checkoutTransaction(true,async tx=>{
      await tx.$executeRaw`UPDATE savedForLater SET quantity=quantity WHERE userId=${userId} AND productId=${productId}`
      const p=await tx.products.findFirst({where:{id:productId,isActive:true,isApproved:true},select:{moq:true}})
      if(!p)throw new SavedCartError(404,'SAVED_PRODUCT_UNAVAILABLE','This listing is unavailable.')
      const old=await tx.savedForLater.findUnique({where:{userId_productId:{userId,productId}}})
      const option=hasVariant?(body.variantId??null):(old?.variantId??null)
      if(option && !await tx.productVariants.findFirst({where:{id:option,productId},select:{id:true}}))throw new SavedCartError(400,'SAVED_OPTION_UNAVAILABLE','The selected option is not available for this listing.')
      if(old?.variantId&&old.variantId!==option)throw new SavedCartError(409,'SAVED_OTHER_OPTION','This listing already has a different saved option. Review that saved item before replacing it.')
      const qty=requested??old?.quantity??exactPurchaseQuantity(p.moq)
      if(qty==null)throw new SavedCartError(400,'SAVED_QUANTITY_REQUIRED','Enter the quantity you want to save.')
      const movedFrom=body.movedFrom??old?.movedFrom??'cart'
      return old?tx.savedForLater.update({where:{id:old.id},data:{quantity:qty,variantId:option,movedFrom}}):
        tx.savedForLater.create({data:{userId,productId,variantId:option,quantity:qty,movedFrom}})
    })

    return NextResponse.json({
      success: true,
      data: item,
      message: 'Item saved for later',
    })
  } catch (error) {
    if(error instanceof SavedCartError)return NextResponse.json({error:error.message,code:error.code},{status:error.status})
    console.error('SaveForLater POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'save-for-later-write', 30, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const userId = auth.user.id
    const { searchParams } = new URL(request.url)
    const productId = searchParams.get('productId')

    if (!productId) {
      return NextResponse.json({ error: 'productId is required' }, { status: 400 })
    }

    await db.savedForLater.deleteMany({ where: { userId, productId } })

    return NextResponse.json({ success: true, message: 'Item removed from saved for later' })
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
