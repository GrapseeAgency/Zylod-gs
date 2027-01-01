import {orderedSpecs,specPlan} from './structured-listing-specifications'
import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {authoringOwner,listingCategoryPath,ListingReviewIssue,requireOwnReviewedMedia} from './approved-listing-review'
import {planTierEdit} from './listing-tier-edit'
import {planSellerProductEdit,SellerProductEditError} from './seller-product-edit'
import {listingVideoCountAllowed} from './product-media-contract'
import {type ProductPayload} from './product-contract'
export const editInclude={specifications:orderedSpecs,category:{select:{id:true,name:true,slug:true}},priceTiers:{orderBy:{minQty:'asc'}},images:{orderBy:{sortOrder:'asc'}},videos:{orderBy:{sortOrder:'asc'}},variants:{orderBy:{variantName:'asc'}}} satisfies Prisma.productsInclude
export type Current=Prisma.productsGetPayload<{include:typeof editInclude}>
export const validEditKey=(x:string|null):x is string=>!!x&&/^[A-Za-z0-9_-]{16,100}$/.test(x)
const H=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
export const editReceiptId=(owner:string,key:string)=>'listing-edit-'+H([owner,key]),action='product_updated'
export async function editOriginal(owner:string,id:string,key:string,tx:Pick<Prisma.TransactionClient,'auditLogs'>=db){
 const x=await tx.auditLogs.findFirst({where:{id:editReceiptId(owner,key),actorId:owner,action,entityType:'products'},select:{entityId:true,metadata:true}});if(!x)return null
 if(x.entityId!==id)throw new ListingReviewIssue(409,'EDIT_KEY_DIFFERENT_LISTING')
 const r=JSON.parse(x.metadata??'null')?.reviewedOriginal;if(!r||r.ownerId!==owner||r.productId!==id||r.product?.id!==id||r.product.supplierId!==r.supplierProfileId)throw new ListingReviewIssue(503,'EDIT_ORIGINAL_UNAVAILABLE');return r
}
export async function editedBasis(tx:Prisma.TransactionClient,owner:string,current:Current,payload:ProductPayload,ids:(string|null)[]){
 const supplier=await authoringOwner(tx,owner);await requireOwnReviewedMedia(tx,owner,supplier.id,payload);if(current.supplierId!==supplier.id)throw new ListingReviewIssue(404,'PRODUCT_NOT_FOUND');if(payload.expectedUpdatedAt===undefined||payload.expectedInventoryRevision===undefined)throw new ListingReviewIssue(428,'CURRENT_LISTING_REVISION_REQUIRED')
 if(!listingVideoCountAllowed(payload.videos,current.videos))throw new ListingReviewIssue(422,'PRODUCT_VIDEO_LIMIT');const categoryPath=await listingCategoryPath(tx,payload.categoryId),variantPlan=await planSellerProductEdit(tx,current,payload),tiers=planTierEdit(current.priceTiers,payload.priceTiers,ids,true)
 if(payload.variants?.length&&payload.stockQuantity!==variantPlan.total)throw new SellerProductEditError('The total stock must equal the exact quantities in all options.','VARIANT_STOCK_TOTAL_MISMATCH')
 const specificationChanges=specPlan(current.specifications,payload.specifications)
 const result={ownerId:owner,supplier,...(payload.specifications===undefined?{}:{specificationChanges}),productId:current.id,categoryPath,expectedInventoryRevision:current.inventoryRevision,expectedUpdatedAt:current.updatedAt.toISOString(),currentPublished:current.isActive&&current.isApproved,historicalOrdersChanged:false,proposed:payload,tierChanges:tiers.entries.map(e=>({existingId:e.old?.id??null,prior:e.old,proposed:e.data})),removedTierIds:tiers.removed.map(t=>t.id).sort(),variantChanges:variantPlan.entries.map(e=>({existingId:e.previous?.id??null,proposed:e.input})),removedVariantIds:variantPlan.removed.map(v=>v.id).sort()}
 return {...result,reviewRevision:H(result)}
}
