import { db } from './db'
import { ListingIssue } from './supplier-listing-register'

type Choice = 'approve' | 'reject'

/** An unpublished newly submitted listing is not already rejected. Write the
 * actual staff decision and the catalog flag together. The original listing,
 * seller and commercial histories are never deleted by an operator decision. */
export async function recordProductDecision(productId:string, actorId:string, action:Choice, reason:string|undefined, expectedUpdatedAt?:string) {
  return db.$transaction(async tx => {
    const existing = await tx.products.findUnique({
      where:{id:productId},
      select:{id:true,name:true,supplierId:true,isApproved:true,isActive:true,updatedAt:true},
    })
    if(!existing)throw new ListingIssue(404,'PRODUCT_NOT_FOUND')
    if(expectedUpdatedAt!==undefined&&new Date(expectedUpdatedAt).getTime()!==existing.updatedAt.getTime())throw new ListingIssue(409,'PRODUCT_REVIEW_CHANGED')
    const approved = action==='approve'
    if(approved&&existing.isApproved)throw new ListingIssue(409,'PRODUCT_ALREADY_APPROVED')
    let kind='approved_listing_unpublished'
    if(!approved&&!existing.isApproved){
      const where={entityType:'products',entityId:productId,action:{in:['product_approve','product_reject']}}
      const last=await tx.auditLogs.findFirst({where,orderBy:{createdAt:'desc'},select:{createdAt:true}})
      if(last){
        const decisions=await tx.auditLogs.findMany({where:{...where,createdAt:last.createdAt},select:{action:true},distinct:['action']})
        if(decisions.length!==1)throw new ListingIssue(409,'PRODUCT_REVIEW_HISTORY_CONFLICT')
        if(decisions[0].action==='product_reject')throw new ListingIssue(409,'PRODUCT_ALREADY_REJECTED')
      }
      if(!reason?.trim())throw new ListingIssue(422,'REJECTION_REASON_REQUIRED')
      kind='unpublished_listing_rejected'
    } else if(approved) kind='product_approval_recorded'
    const finalized=await tx.products.updateMany({
      where:{id:productId,isApproved:existing.isApproved,updatedAt:existing.updatedAt},
      data:{isApproved:approved},
    })
    if(finalized.count!==1)throw new ListingIssue(409,'PRODUCT_REVIEW_CHANGED')
    const product=await tx.products.findUniqueOrThrow({where:{id:productId}})
    await tx.auditLogs.create({data:{
      actorId,action:'product_'+action,entityType:'products',entityId:productId,
      metadata:JSON.stringify({reason:reason??null,productName:existing.name,supplierId:existing.supplierId,decisionSource:kind,
        before:{isApproved:existing.isApproved},after:{isApproved:product.isApproved}}),
    }})
    return {product,supplierId:existing.supplierId,decision:approved?'approved':'rejected'}
  })
}
