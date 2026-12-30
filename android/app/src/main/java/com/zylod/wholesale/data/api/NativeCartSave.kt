package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.POST
import retrofit2.http.Path
import java.math.BigDecimal

interface NativeCartSaveApi {
    @POST("api/cart/{id}/save-for-later")
    suspend fun transfer(@Path("id") itemId:String,@Body body:CartSaveRequest):Response<CartSaveEnvelope>
}
@Serializable data class CartSaveRequest(val action:String,val reviewKey:String?=null)
@Serializable data class CartSaveEnvelope(val success:Boolean=false,val data:JsonObject?=null,val replayed:Boolean?=null)
@Serializable data class CartSavePreview(
    val cartItemId:String,val cartId:String,val productId:String,val productName:String,val supplierId:String,
    val variantId:String?=null,val variantName:String?=null,val variantValue:String?=null,val variantSku:String?=null,
    val unit:String,val bundleSize:Double?=null,val purchasingUnit:String,val cartQuantity:Double,
    val existingSavedItemId:String?=null,val existingSavedVariantId:String?=null,
    val previousSavedQuantity:Double,val resultingSavedQuantity:Double?=null,val ready:Boolean=false,val reason:String?=null,val reviewKey:String?=null,
)
@Serializable data class CartSaveReceipt(
    val cartItemId:String,val cartId:String,val savedItemId:String,val productId:String,val variantId:String?=null,
    val movedQuantity:Double,val previousSavedQuantity:Double,val resultingSavedQuantity:Double,
    val unit:String,val bundleSize:Double?=null,val reviewKey:String,
)
internal fun CartSavePreview.matchesCartLine(line:CartItemData):Boolean =
    cartItemId==line.id&&productId==line.productId&&supplierId==line.supplierId&&variantId==line.variantId&&
    variantName==line.variantName&&variantValue==line.variantValue&&canonicalRecordedSku(variantSku)==line.variantSku&&
    cartQuantity==line.quantity&&unit==line.unit&&bundleSize==line.bundleSize&&productName==line.productName
internal fun CartSavePreview.canConfirm():Boolean=
    ready&&reason.isNullOrBlank()&&reviewKey?.matches(Regex("[a-f0-9]{64}"))==true&&
        cartItemId.isNotBlank()&&cartId.isNotBlank()&&productId.isNotBlank()&&supplierId.isNotBlank()&&
        validRecordedCartBasis(unit,bundleSize)&&parseWholesaleQuantity(exactQuantityText(cartQuantity))==cartQuantity&&
        previousSavedQuantity.isFinite()&&previousSavedQuantity>=0&&
        (previousSavedQuantity==0.0||parseWholesaleQuantity(exactQuantityText(previousSavedQuantity))==previousSavedQuantity)&&
        (existingSavedItemId==null||existingSavedVariantId==variantId)&&resultingSavedQuantity!=null&&
        resultingSavedQuantity.isFinite()&&BigDecimal.valueOf(cartQuantity).add(BigDecimal.valueOf(previousSavedQuantity))
            .compareTo(BigDecimal.valueOf(resultingSavedQuantity))==0

internal fun CartSaveReceipt.matchesReview(review:CartSavePreview):Boolean =
    review.canConfirm()&&reviewKey==review.reviewKey&&cartItemId==review.cartItemId&&cartId==review.cartId&&
    productId==review.productId&&variantId==review.variantId&&savedItemId.isNotBlank()&&
    (review.existingSavedItemId==null||review.existingSavedItemId==savedItemId)&&
    unit==review.unit&&bundleSize==review.bundleSize&&movedQuantity==review.cartQuantity&&
    previousSavedQuantity==review.previousSavedQuantity&&resultingSavedQuantity==review.resultingSavedQuantity
