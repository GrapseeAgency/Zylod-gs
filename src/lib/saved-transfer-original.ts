import {NextRequest,NextResponse} from 'next/server'
import {requireUserType} from './auth'
import {db} from './db'
const json=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export async function originalTransfer(r:NextRequest,id:string,direction:'save'|'restore'){
 const a=await requireUserType(r,['buyer']);if(!a.authenticated||!a.user)return json({code:'BUYER_SIGN_IN_REQUIRED'},401)
 const key=r.headers.get('X-Reviewed-Transfer');if(!key||!/^[a-f0-9]{64}$/.test(key))return json({code:'ORIGINAL_REVIEW_REQUIRED'},428)
 if(r.nextUrl.searchParams.size||!id||id.length>190)return json({code:'EXACT_SOURCE_REQUIRED'},400)
 const toSaved=direction==='save',action=toSaved?'cart_line_saved_for_later':'saved_item_moved_to_cart',entityType=toSaved?'cartItems':'savedForLater'
 try{
  const row=await db.auditLogs.findFirst({where:{id:(toSaved?'cart-to-saved:':'saved-to-cart:')+id,actorId:a.user.id,action,entityType,entityId:id},select:{id:true,metadata:true,createdAt:true}})
  if(!row)return json({code:'TRANSFER_RECEIPT_NOT_FOUND'},404)
  const receipt=JSON.parse(row.metadata??'null')
  if(!receipt||receipt[toSaved?'cartItemId':'savedItemId']!==id||typeof receipt.reviewKey!=='string')return json({code:'TRANSFER_RECEIPT_UNAVAILABLE'},503)
  if(receipt.reviewKey!==key)return json({code:'ORIGINAL_REVIEW_CHANGED'},409)
  return json({success:true,data:receipt,ownerId:a.user.id,filingReceipt:{id:row.id,createdAt:row.createdAt.toISOString()},replayed:true,cartChanged:false,savedRegisterChanged:false})
 }catch{return json({code:'TRANSFER_RECEIPT_UNAVAILABLE'},503)}
}
