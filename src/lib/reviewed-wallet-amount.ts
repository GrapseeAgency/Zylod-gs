import {readPurchaseInputJson} from './purchase-input-json'
import {exactPurchaseQuantity} from './purchase-quantity'

/** Preserve the numeric token until the whole-poisha check. JSON.parse alone
 * rounds e.g. 50.01000000000000001 into the different instruction 50.01.
 * The remaining fields and each entry point's existing limits are unchanged. */
export async function readReviewedWalletAmount(request:Request){
 const {body,paymentProofAmount}=await readPurchaseInputJson(request)
 if(!body||typeof body!=='object'||Array.isArray(body)||!Object.prototype.hasOwnProperty.call(body,'amount'))return body
 return {...body,amount:exactPurchaseQuantity(paymentProofAmount)}
}
