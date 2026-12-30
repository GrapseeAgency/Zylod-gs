package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.Header
import retrofit2.http.Body

interface NativeCartQuantityApi{
    @GET("api/cart/{id}/quantity-filings")
    suspend fun quote(@Path("id") id:String,@Query("quantity") quantity:String):Response<CartQuantityEnvelope>
    @POST("api/cart/{id}/quantity-filings")
    suspend fun file(@Path("id") id:String,@Header("Idempotency-Key") key:String,@Body request:CartQuantityRequest):Response<CartQuantityEnvelope>
}
@Serializable data class CartQuantityEnvelope(val success:Boolean=false,val data:CartQuantityQuote?=null,val replayed:Boolean?=null)
@Serializable data class CartQuantityQuote(
    val cartItemId:String,val productId:String,val supplierId:String,val variantId:String?=null,
    val productName:String,val productSku:String?=null,val variantName:String?=null,val variantValue:String?=null,val variantSku:String?=null,
    val unit:String,val bundleSize:Double?=null,val currency:String,
    val previousQuantity:Double,val previousUnitPrice:Double,val quantity:Double,val unitPrice:Double,
    val priceSource:String,val appliedTierId:String?=null,val lineGoodsAmount:Double,
    val moq:Double,val maxOrderQty:Double?=null,val stockQuantity:Double,val reviewedLineRevision:String,
    val appliedAt:String?=null,
)
@Serializable data class CartQuantityRequest(
    val expectedLineRevision:String,val expectedQuantity:String,val quantity:Double,val expectedUnitPrice:Double,
    val currency:String,val recoverOnly:Boolean?=null,
)
@Serializable data class CartQuantityAttempt(val key:String,val quote:CartQuantityQuote)

internal fun CartQuantityQuote.matchesCartReview(row:CartItemData,target:Double):Boolean =
    cartItemId==row.id&&productId==row.productId&&supplierId==row.supplierId&&variantId==row.variantId&&
        productName==row.productName&&variantName==row.variantName&&variantValue==row.variantValue&&canonicalRecordedSku(variantSku)==row.variantSku&&
        unit==row.unit&&bundleSize==row.bundleSize&&previousQuantity==row.quantity&&previousUnitPrice==row.unitPrice&&
        quantity==target&&moq==row.moq&&maxOrderQty==row.maxOrderQty&&stockQuantity==row.stockQuantity&&
        reviewedLineRevision==row.reviewedLineRevision&&validQuote()&&appliedAt==null

internal fun CartQuantityQuote.validQuote():Boolean =
    reviewedLineRevision.matches(Regex("cart1:[0-9a-f]{64}"))&&cartItemId.isNotBlank()&&productId.isNotBlank()&&supplierId.isNotBlank()&&
        currency=="BDT"&&validRecordedCartBasis(unit,bundleSize)&&
        parseWholesaleQuantity(exactQuantityText(previousQuantity))==previousQuantity&&
        parseWholesaleQuantity(exactQuantityText(quantity))==quantity&&quantity<=10000&&
        previousUnitPrice.isFinite()&&previousUnitPrice>=0&&unitPrice.isFinite()&&unitPrice>=0&&lineGoodsAmount.isFinite()&&lineGoodsAmount>=0&&
        stockQuantity.isFinite()&&quantity<=stockQuantity&&quantity>=moq&&moq.isFinite()&&
        (maxOrderQty==null||maxOrderQty.isFinite()&&quantity<=maxOrderQty)&&priceSource.isNotBlank()

internal fun CartQuantityAttempt.request(recover:Boolean=false)=CartQuantityRequest(
    quote.reviewedLineRevision,exactQuantityText(quote.previousQuantity),quote.quantity,quote.unitPrice,quote.currency,
    if(recover)true else null)
internal fun CartQuantityEnvelope.checkedReceipt(attempt:CartQuantityAttempt):CartQuantityQuote? =
    data?.takeIf{success&&replayed!=null&&!it.appliedAt.isNullOrBlank()&&it.validQuote()&&it.copy(appliedAt=null)==attempt.quote}
