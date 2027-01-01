import type {Prisma} from '@prisma/client'
import {db} from './db'
import {removeKyc} from './kyc-private'
/** Deleting/replacing a supplier-profile row is not an instruction to erase
 * a separately filed private application document. Never unlink it on doubt. */
export async function releaseSupplierImage(ref:string|null){
 if(!ref)return
 const owner=await db.buyerSellerApplicationDocuments.findFirst({where:{privateRef:ref},select:{id:true}})
 if(!owner)await removeKyc(ref)
}

/** Only the named profile/type is checked; never return a private reference
 * or read a document merely to determine whether the old replacement writer
 * may run. An applicant original or a reviewed register filing is retained. */
export async function hasRetainedSupplierFiling(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,profileId:string,kind:string){
 const rows=await tx.$queryRaw<{found:number}[]>`SELECT 1 AS found FROM sellerVerificationDocuments d WHERE d.supplierId=${profileId} AND d.documentType=${kind} AND (EXISTS (SELECT 1 FROM auditLogs a WHERE a.entityId=d.id AND a.action='reviewed_supplier_document_filed' AND a.entityType='supplier_document_filing') OR EXISTS (SELECT 1 FROM buyerSellerApplicationDocuments app WHERE app.privateRef=d.fileUrl)) LIMIT 1`
 return rows.length>0
}
