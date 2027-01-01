import type {Prisma} from '@prisma/client'
import {db} from './db'
import {notificationRevision} from './category-follow-preference'
import {removalReview} from './saved-register-removal'
import {catalogCardTerms} from './search-listing-terms'
import {projectSaved,savedProduct} from './saved-product-projection'
import {reviewedPurchaseUnitLabel,isUsableReviewedPurchaseBasis} from './purchase-basis-precondition'
import {exactOrdinaryAmounts} from './ordinary-settlement'
export type Shelf='wishlist'|'products'|'later'|'categories'
type Position={id:string;before:Date}
type Goods=Prisma.productsGetPayload<typeof savedProduct>
export class ShelfInput extends Error{}
const clean=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=190
function readAfter(raw:string|null,owner:string,kind:Shelf):Position|null{
 if(raw===null)return null
 try{if(!/^[A-Za-z0-9_-]{1,1200}$/.test(raw))throw Error()
  const data=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'))
  if(!Array.isArray(data)||data.length!==5||data[0]!==1||data[1]!==owner||data[2]!==kind||!clean(data[4])||typeof data[3]!=='string')throw Error()
  const when=new Date(data[3]);if(!Number.isFinite(when.getTime())||when.toISOString()!==data[3])throw Error()
  return {before:when,id:data[4]}
 }catch{throw new ShelfInput('Invalid saved-register position')}
}
const publication=(p:Goods)=>!p.isApproved?'not_approved':!p.isActive?'retired':'published'
export function savedListing(p:Goods){
 const state=publication(p),live=state==='published',basis=live&&isUsableReviewedPurchaseBasis(p),terms=live?catalogCardTerms(p):null
 return {productId:p.id,publication:state,name:live?p.name:null,sku:live?p.sku:null,image:live?p.thumbnailUrl:null,
  supplier:live?p.supplier:null,listedCurrency:live?p.currency:null,moq:basis?p.moq:null,unit:basis?p.unit:null,bundleSize:basis?p.bundleSize:null,
  purchasingUnit:basis?reviewedPurchaseUnitLabel(p):null,requiresVariant:live?p.variants.length>0:null,
  minimumQuote:terms?.available&&terms.min!==null&&terms.max!==null?{currency:'BDT',low:terms.min,high:terms.max,quantity:p.moq,unit:reviewedPurchaseUnitLabel(p)}:null,
  quoteState:!live?state:terms?.available?'current_at_minimum':p.currency!=='BDT'?'not_a_bdt_listing':!basis?'invalid_basis':'not_quotable_at_minimum'}
}
export async function savedRegister(owner:string,q:URLSearchParams){
 for(const key of q.keys())if(!['kind','after','limit','itemId'].includes(key)||q.getAll(key).length!==1)throw new ShelfInput('Invalid saved-register query')
 const kind=q.get('kind') as Shelf
 if(!['wishlist','products','later','categories'].includes(kind))throw new ShelfInput('Choose a saved register')
 const item=q.get('itemId'),raw=q.get('limit'),limit=raw===null?20:Number(raw)
 if((raw!==null&&!/^\d+$/.test(raw))||!Number.isSafeInteger(limit)||limit<1||limit>50||(item!==null&&(!clean(item)||q.has('after')||q.has('limit'))))throw new ShelfInput('Invalid saved-register selection')
 const pos=readAfter(q.get('after'),owner,kind),where={...(item===null?{}:{id:item}),...(pos?{OR:[{createdAt:{lt:pos.before}},{createdAt:pos.before,id:{lt:pos.id}}]}:{})}
 const by=[{createdAt:'desc' as const},{id:'desc' as const}],take=item===null?limit+1:1
 return db.$transaction(async tx=>{
  let rows:{id:string;savedAt:string;[k:string]:unknown}[],total:number
  if(kind==='later'){
   const filter={userId:owner}
   const rs=await tx.savedForLater.findMany({where:{...filter,...where},orderBy:by,take,include:{product:savedProduct}})
   total=await tx.savedForLater.count({where:filter})
   rows=rs.map(r=>{const p=savedListing(r.product),s=projectSaved(r).savedTerms,price=s.currentUnitPrice
    const goods=price===null?null:exactOrdinaryAmounts([{unitPrice:price,quantity:r.quantity}])?.payable??null
    return {id:r.id,savedAt:r.createdAt.toISOString(),...(item?{removalReview:removalReview(owner,kind,r)}:{}),source:'saved_for_later',product:p,storedVariantId:r.variantId,quantity:r.quantity,recordedOrigin:r.movedFrom,
     selectedVariantSku:s.variantSku,selectedVariantName:s.variantName,selectedVariantValue:s.variantValue,
     savedQuote:price!==null&&goods!==null?{currency:'BDT',unitPrice:price,quantity:r.quantity,goods,purchasingUnit:s.purchasingUnit}:null,
     moveReviewAvailable:price!==null&&goods!==null,moveBlocker:s.reason??(goods===null?'Amount cannot be quoted exactly':null)}
   })
  }else if(kind==='categories'){
   const filter={buyerId:owner},rs=await tx.followedCategories.findMany({where:{...filter,...where},orderBy:by,take,include:{category:{select:{id:true,name:true,iconUrl:true,isActive:true}}}})
   total=await tx.followedCategories.count({where:filter});const rev=item&&rs[0]?await notificationRevision(tx,owner,rs[0].id):null;rows=rs.map(r=>({id:r.id,savedAt:r.createdAt.toISOString(),...(item?{removalReview:removalReview(owner,kind,r)}:{}),source:'explicit_category_follow',...(item?{notifyRevision:rev}:{}),notifyOnNew:r.notifyOnNew,category:{id:r.categoryId,active:r.category.isActive,name:r.category.isActive?r.category.name:null,icon:r.category.isActive?r.category.iconUrl:null}}))
  }else{
   const filter={buyerId:owner},rs=await tx.wishlists.findMany({where:{...filter,...where},orderBy:by,take,include:{product:savedProduct}})
   total=await tx.wishlists.count({where:filter});rows=rs.map(r=>({id:r.id,savedAt:r.createdAt.toISOString(),...(item?{removalReview:removalReview(owner,kind,r)}:{}),source:'explicit_product_save',product:savedListing(r.product),selection:'listing_only',storedVariantId:null,quantity:null,...(item?{note:r.note}:{} )}))
  }
  const base={ownerId:owner,kind,automaticCartAdd:false,orderCreated:false}
  if(item!==null)return rows.length?{...base,row:rows[0]}:null
  const more=rows.length>limit,page=rows.slice(0,limit),end=page.at(-1)
  return {...base,rows:page,totalMatching:total,next:more&&end?Buffer.from(JSON.stringify([1,owner,kind,end.savedAt,end.id])).toString('base64url'):null}
 })
}
