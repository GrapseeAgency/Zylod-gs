package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Path

interface SavedMoveWire {
    @retrofit2.http.POST("api/save-for-later/{itemId}/move-to-cart")
    suspend fun reviewMove(@Path("itemId") itemId:String,@retrofit2.http.Body body:SavedMoveBody):Response<SavedMoveReviewEnvelope>

    @retrofit2.http.POST("api/save-for-later/{itemId}/move-to-cart")
    suspend fun confirmMove(@Path("itemId") itemId:String,@retrofit2.http.Body body:SavedMoveBody):Response<SavedMoveReceiptEnvelope>

    @GET("api/save-for-later/{itemId}/move-to-cart")
    suspend fun originalMove(@Path("itemId") itemId:String,@retrofit2.http.Header("X-Reviewed-Transfer") key:String):Response<SavedMoveOriginal>

}

// The server distinguishes absent quantity (use the saved quantity) from an explicit
// invalid null. The owner-bound Retrofit converter deliberately encodes other defaults.
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@Serializable data class SavedMoveBody(val action:String,
    @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) val quantity:String?=null,
    @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) val reviewKey:String?=null)
@Serializable data class SavedMoveReviewEnvelope(val success:Boolean=false,val data:SavedMoveReview?=null)
@Serializable data class SavedMoveReceiptEnvelope(val success:Boolean=false,val replayed:Boolean=false,val data:SavedMoveReceipt?=null)
@Serializable data class SavedMoveReview(
    val savedItemId:String?=null,val productId:String?=null,val productName:String?=null,val productSku:String?=null,
    val variantId:String?=null,val variantName:String?=null,val variantValue:String?=null,val variantSku:String?=null,
    val savedQuantity:Double?=null,val requestedQuantity:Double?=null,val unit:String?=null,val bundleSize:Double?=null,
    val purchasingUnit:String?=null,val currency:String?=null,val moq:Double?=null,val maxOrderQty:Double?=null,
    val availableStock:Double?=null,val previousCartQuantity:Double?=null,val cartQuantity:Double?=null,
    val currentUnitPrice:Double?=null,val cartLineGoods:Double?=null,val ready:Boolean=false,val reason:String?=null,val reviewKey:String?=null,
)
@Serializable data class SavedMoveReceipt(
    val savedItemId:String?=null,val productId:String?=null,val variantId:String?=null,val savedQuantity:Double?=null,
    val addedQuantity:Double?=null,val previousCartQuantity:Double?=null,val cartQuantity:Double?=null,
    val currentUnitPrice:Double?=null,val cartLineGoods:Double?=null,val cartId:String?=null,val cartItemId:String?=null,
    val unit:String?=null,val bundleSize:Double?=null,val reviewKey:String?=null,
)

@Serializable data class SavedMoveFiling(val id:String,val createdAt:String)
@Serializable data class SavedMoveOriginal(val success:Boolean,val ownerId:String,val replayed:Boolean,val data:SavedMoveReceipt,
    val filingReceipt:SavedMoveFiling,val cartChanged:Boolean,val savedRegisterChanged:Boolean)
