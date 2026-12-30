package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.Response
import retrofit2.http.*

@Serializable data class NativeReviewBody(val productId:String,val rating:Int,val title:String="",val comment:String="",
    val durability:String="",val images:List<String> = emptyList(),val recoverOnly:Boolean=false)
@Serializable data class NativeReviewRecord(val id:String?=null,val productId:String?=null,val rating:Int?=null,
    val title:String?=null,val comment:String?=null,val durability:String?=null,val images:List<String>?=null,
    val verifiedPurchase:Boolean?=null,val createdAt:String?=null)
@Serializable data class NativeReviewReplyEnvelope(val success:Boolean=false,val data:NativeReviewRecord?=null,val replayed:Boolean?=null)
@Serializable data class ReviewPhotoReceipt(val url:String?=null,val type:String?=null,val size:Long?=null,
    val uploadedBy:String?=null,val productId:String?=null,val uploadKey:String?=null)
interface NativeReviewFilingApi {
    @GET("api/reviews") suspend fun mine(@Query("productId") productId:String,@Query("view") view:String="mine"):Response<NativeReviewReplyEnvelope>
    @POST("api/reviews/filing-receipts") suspend fun file(@Header("Idempotency-Key") key:String,@Body draft:NativeReviewBody):Response<NativeReviewReplyEnvelope>
    @Multipart @POST("api/uploads/review-media/prepared-photo") suspend fun upload(@Header("Idempotency-Key") key:String,@Part file:MultipartBody.Part,
        @Part("productId") productId:RequestBody):Response<ApiEnvelope<ReviewPhotoReceipt>>
}
