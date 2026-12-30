package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.Header
import retrofit2.http.POST
import java.math.BigDecimal

/** Existing durable POST /api/cart/bulk contract, with exactly one reviewed
 * line. A recovered receipt is historical and does not re-add the line. */
interface NativePdpCartApi {
    @POST("api/cart/bulk")
    suspend fun submit(@Header("Idempotency-Key") key:String,@Body body:PdpCartRequest):Response<PdpCartReply>
}
@Serializable data class PdpCartLine(
    val productId:String,val variantId:String?,val quantity:Double,
    val expectedItem:JsonObject,val expectedUnitPrice:Double,val expectedCurrency:String,
)
@Serializable data class PdpCartRequest(val items:List<PdpCartLine>,val recoverOnly:Boolean?=null)
@Serializable data class PdpCartAttempt(val key:String,val line:PdpCartLine)
@Serializable data class PdpCartReceipt(val id:String?=null,val cartId:String?=null,val createdAt:String?=null)
@Serializable data class PdpCartQuote(val currency:String?=null,val unitPrice:Double?=null,val lineTotal:Double?=null,val item:JsonObject?=null)
@Serializable data class PdpCartResult(
    val productId:String?=null,val variantId:String?=null,val status:String?=null,val quantity:Double?=null,
    val previousQuantity:Double?=null,val reason:String?=null,val details:JsonObject?=null,val cartQuoteAtAdd:PdpCartQuote?=null,
    val cartItemId:String?=null,
)
@Serializable data class PdpCartReply(val success:Boolean=false,val replayed:Boolean?=null,val filingReceipt:PdpCartReceipt?=null,
    val results:List<PdpCartResult> = emptyList(),val cartProjection:String?=null)
data class PdpCartReviewChange(val previous:PdpCartLine,val current:PdpCartLine?)

internal fun reviewedPdpLine(product:ProductDetailDto,wire:JsonObject?,raw:String,variantId:String?):PdpCartLine? {
    if(wire==null || wire.wireText("id")!=product.id || wire.wireText("currency")!="BDT" || product.currency!="BDT")return null
    if(wire["isActive"]!=JsonPrimitive(true) || wire["isApproved"]!=JsonPrimitive(true) || product.purchaseIssue(raw,variantId)!=null)return null
    val qty=parseWholesaleQuantity(raw)?.takeIf {it<=10000} ?: return null
    val item=wire.reviewedSampleItem(variantId) ?: return null
    if(item.wireText("selection")=="listing_with_options")return null
    val price=wholesaleUnitPrice(product.basePrice,product.selectedVariant(variantId)?.priceOverride,product.priceTiers,qty)
    if(!price.isFinite() || price<=0)return null
    return PdpCartLine(product.id,variantId,qty,item,price,"BDT")
}
internal fun PdpCartLine.sameReview(other:PdpCartLine):Boolean =
    productId==other.productId && variantId==other.variantId && quantity==other.quantity &&
        expectedUnitPrice==other.expectedUnitPrice && expectedCurrency==other.expectedCurrency && expectedItem.sameSampleTerms(other.expectedItem)

private fun decimal(value:Double?)=value?.takeIf{it.isFinite()}?.let{BigDecimal.valueOf(it)}
/** Strong per-line receipt verification. A valid rejected receipt confirms
 * no addition, not success. A missing/malformed response stays recoverable. */
internal fun PdpCartReply.checkedResult(attempt:PdpCartAttempt):PdpCartResult? {
    val receipt=filingReceipt ?: return null
    if(!success || replayed==null || receipt.id.isNullOrBlank() || receipt.cartId.isNullOrBlank() ||
        receipt.createdAt.isNullOrBlank() || cartProjection!=(if(replayed==true)"not_read_on_replay" else "current_at_read"))return null
    val item=attempt.line;val row=results.singleOrNull() ?: return null
    if(row.productId!=item.productId || row.variantId!=item.variantId)return null
    val q=decimal(row.quantity) ?: return null
    val requested=decimal(item.quantity) ?: return null
    when(row.status) {
        "rejected" -> if(q.compareTo(requested)!=0 || row.reason.isNullOrBlank() || row.cartItemId!=null)return null
        "added" -> if(q.compareTo(requested)!=0)return null
        "merged" -> {
            val previous=decimal(row.previousQuantity)?.takeIf {it.signum()>0} ?:return null
            if(q.compareTo(previous+requested)!=0)return null
        }
        else -> return null
    }
    // Accepted amount/quantity is the historical addition. Never fabricate a
    // current quote from the old listing if the server omitted its quote.
    if(row.status!="rejected") {
        if(row.cartItemId!=null&&row.cartItemId.isBlank())return null
        row.cartQuoteAtAdd?.let{quote ->
            val price=decimal(quote.unitPrice)?.takeIf {it.signum()>=0} ?:return null
            val total=decimal(quote.lineTotal)?.takeIf {it.signum()>=0} ?:return null
            if(quote.item?.sameSampleTerms(item.expectedItem)!=true || quote.currency!=item.expectedCurrency ||
                total.subtract(q*price).abs()>BigDecimal("0.0000001"))return null
        }
    }
    return row
}
