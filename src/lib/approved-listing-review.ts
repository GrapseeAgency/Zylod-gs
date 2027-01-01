import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {specPlan} from './structured-listing-specifications'
import {roundQty,type ProductPayload} from './product-contract'

import {ListingReviewIssue} from './listing-review-issue'
export {ListingReviewIssue}
type Tx=Pick<Prisma.TransactionClient,'supplierProfiles'|'categories'>
export async function authoringOwner(tx:Tx,owner:string){
 const s=await tx.supplierProfiles.findUnique({where:{userId:owner},select:{id:true,companyName:true,verificationStatus:true,user:{select:{userType:true,accountStatus:true}}}})
 if(!s||s.user.userType!=='supplier'||s.user.accountStatus!=='active')throw new ListingReviewIssue(403,'SUPPLIER_ROLE_REQUIRED')
 if(s.verificationStatus!=='approved')throw new ListingReviewIssue(403,'SUPPLIER_APPROVAL_REQUIRED')
 return {id:s.id,companyName:s.companyName,verificationStatus:s.verificationStatus}
}
export async function listingReview(tx:Tx,owner:string,payload:ProductPayload){
 if(payload.expectedInventoryRevision!==undefined||payload.expectedUpdatedAt!==undefined||payload.isActive!==undefined||payload.variants?.some(v=>v.id!==undefined))throw new ListingReviewIssue(422,'CREATE_EXPECTS_NEW_LISTING_ONLY')
 if(payload.variants?.length&&payload.stockQuantity!==roundQty(payload.variants.reduce((a,v)=>a+v.stockQuantity,0)))throw new ListingReviewIssue(422,'VARIANT_STOCK_TOTAL_MISMATCH')
 const supplier=await authoringOwner(tx,owner),categoryPath=await listingCategoryPath(tx,payload.categoryId)
 const specifications=specPlan([],payload.specifications)
 const basis={ownerId:owner,supplier,categoryPath,payload,...(payload.specifications===undefined?{}:{specificationChanges:specifications}),listingAfterFiling:'pending_marketplace_moderation',published:false} as const
 return {...basis,reviewRevision:createHash('sha256').update(JSON.stringify(basis)).digest('hex')}
}

export async function listingCategoryPath(tx:Tx,categoryId:string){
 const seen=new Set<string>(),categoryPath:{id:string;name:string;parentId:string|null}[]=[]
 let id:string|null=categoryId
 while(id!==null){if(seen.has(id))throw new ListingReviewIssue(409,'CATEGORY_NOT_AVAILABLE');seen.add(id)
  const c:{id:string;name:string;parentId:string|null;isActive:boolean}|null=await tx.categories.findUnique({where:{id},select:{id:true,name:true,parentId:true,isActive:true}})
  if(!c||!c.isActive)throw new ListingReviewIssue(409,'CATEGORY_NOT_AVAILABLE')
  categoryPath.push({id:c.id,name:c.name,parentId:c.parentId});id=c.parentId
 }
 return categoryPath.reverse()
}
