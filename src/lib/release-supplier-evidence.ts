import {db} from './db'
import {removeKyc} from './kyc-private'
/** Deleting/replacing a supplier-profile row is not an instruction to erase
 * a separately filed private application document. Never unlink it on doubt. */
export async function releaseSupplierImage(ref:string|null){
 if(!ref)return
 const owner=await db.buyerSellerApplicationDocuments.findFirst({where:{privateRef:ref},select:{id:true}})
 if(!owner)await removeKyc(ref)
}
