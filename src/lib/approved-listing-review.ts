import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {originalAssetFile} from './reviewed-public-asset'
import {specPlan} from './structured-listing-specifications'
import {roundQty,type ProductPayload} from './product-contract'

import {ListingReviewIssue} from './listing-review-issue'
export {ListingReviewIssue}
type Tx=Pick<Prisma.TransactionClient,'supplierProfiles'|'categories'|'auditLogs'>
export async function authoringOwner(tx:Pick<Tx,'supplierProfiles'>,owner:string){
 const s=await tx.supplierProfiles.findUnique({where:{userId:owner},select:{id:true,companyName:true,verificationStatus:true,user:{select:{userType:true,accountStatus:true}}}})
 if(!s||s.user.userType!=='supplier'||s.user.accountStatus!=='active')throw new ListingReviewIssue(403,'SUPPLIER_ROLE_REQUIRED')
 if(s.verificationStatus!=='approved')throw new ListingReviewIssue(403,'SUPPLIER_APPROVAL_REQUIRED')
 return {id:s.id,companyName:s.companyName,verificationStatus:s.verificationStatus}
}
export async function listingReview(tx:Tx,owner:string,payload:ProductPayload){
 if(payload.expectedInventoryRevision!==undefined||payload.expectedUpdatedAt!==undefined||payload.isActive!==undefined||payload.variants?.some(v=>v.id!==undefined))throw new ListingReviewIssue(422,'CREATE_EXPECTS_NEW_LISTING_ONLY')
 if(payload.variants?.length&&payload.stockQuantity!==roundQty(payload.variants.reduce((a,v)=>a+v.stockQuantity,0)))throw new ListingReviewIssue(422,'VARIANT_STOCK_TOTAL_MISMATCH')
 const supplier=await authoringOwner(tx,owner),categoryPath=await listingCategoryPath(tx,payload.categoryId)
 await requireOwnReviewedMedia(tx,owner,supplier.id,payload)
 const specifications=specPlan([],payload.specifications)
 const basis={ownerId:owner,supplier,categoryPath,payload,...(payload.specifications===undefined?{}:{specificationChanges:specifications}),listingAfterFiling:'pending_marketplace_moderation',published:false} as const
 return {...basis,reviewRevision:createHash('sha256').update(JSON.stringify(basis)).digest('hex')}
}

export async function listingCategoryPath(tx:Pick<Tx,'categories'>,categoryId:string){
 const seen=new Set<string>(),categoryPath:{id:string;name:string;parentId:string|null}[]=[]
 let id:string|null=categoryId
 while(id!==null){if(seen.has(id))throw new ListingReviewIssue(409,'CATEGORY_NOT_AVAILABLE');seen.add(id)
  const c:{id:string;name:string;parentId:string|null;isActive:boolean}|null=await tx.categories.findUnique({where:{id},select:{id:true,name:true,parentId:true,isActive:true}})
  if(!c||!c.isActive)throw new ListingReviewIssue(409,'CATEGORY_NOT_AVAILABLE')
  categoryPath.push({id:c.id,name:c.name,parentId:c.parentId});id=c.parentId
 }
 return categoryPath.reverse()
}

// Public readability is not authorship. For the reviewed file namespace, a
// seller cannot present someone else's public upload as their own catalog asset.
export async function requireOwnReviewedMedia(tx:Pick<Tx,'auditLogs'|'supplierProfiles'>,owner:string,supplier:string,payload:Pick<ProductPayload,'images'|'videos'|'thumbnailUrl'>){
 const media=[...(payload.thumbnailUrl?[{url:payload.thumbnailUrl,family:'products'}]:[]),...(payload.images??[]).map(x=>({url:x.imageUrl,family:'products'})),...(payload.videos??[]).map(x=>({url:x.url,family:'videos'}))]
 const eligible=media.filter(x=>/^\/uploads\/(products|videos)\/asset-/.test(x.url))
 if(!eligible.length)return
 const allowed=await tx.supplierProfiles.findFirst({where:{id:supplier,userId:owner,verificationStatus:'approved',user:{accountStatus:'active',userType:'supplier'}},select:{id:true}})
 if(!allowed)throw new ListingReviewIssue(403,'SUPPLIER_APPROVAL_REQUIRED')
 const names=eligible.map(x=>x.url.split('/').at(-1)!)
 if(eligible.some((m,i)=>!originalAssetFile.test(names[i])||m.url!=='/uploads/'+m.family+'/'+names[i]))throw new ListingReviewIssue(422,'CATALOG_ASSET_NOT_AVAILABLE')
 const rows=await tx.auditLogs.findMany({where:{action:'public_catalog_asset_filed',entityType:'catalogMediaAsset',actorId:owner,entityId:{in:[...new Set(names)]}},select:{entityId:true,metadata:true}})
 for(const [i,m] of eligible.entries()){
  const row=rows.find(x=>x.entityId===names[i]);let d
  try{d=JSON.parse(row?.metadata??'null')}catch{throw new ListingReviewIssue(503,'CATALOG_ASSET_ORIGINAL_UNAVAILABLE')}
  if(d?.ownerId!==owner||d?.supplierProfileId!==supplier||d?.assetId!==names[i]||d?.url!==m.url||d?.source!=='reviewed_public_asset')throw new ListingReviewIssue(422,'CATALOG_ASSET_NOT_AVAILABLE')
 }
}
