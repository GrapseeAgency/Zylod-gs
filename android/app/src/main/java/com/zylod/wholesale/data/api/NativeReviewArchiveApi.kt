package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.QueryMap

@Serializable data class PublicReviewWriter(val role:String?=null,val displayName:String?=null,val companyName:String?=null)
@Serializable data class ReviewActorRef(val id:String?=null)
@Serializable data class NativeReviewReply(val id:String?=null,val replyToId:String?=null,val comment:String?=null,
    val createdAt:String?=null,val author:PublicReviewWriter?=null,val buyer:ReviewActorRef?=null,val images:List<String> = emptyList())
@Serializable data class NativeReviewRoot(val id:String?=null,val replyToId:String?=null,val rating:Int?=null,val comment:String?=null,
    val images:List<String> = emptyList(),val verifiedPurchase:Boolean?=null,val createdAt:String?=null,val author:PublicReviewWriter?=null,val buyer:ReviewActorRef?=null,
    val replies:List<NativeReviewReply> = emptyList())
@Serializable data class ReviewRatingBand(val rating:Int?=null,val count:Int?=null)
@Serializable data class NativeReviewSummary(val avgRating:Double?=null,val totalReviews:Int?=null,val ratingDistribution:List<ReviewRatingBand>?=null)
@Serializable data class NativeReviewArchiveData(val reviews:List<NativeReviewRoot>?=null,val summary:NativeReviewSummary?=null)
@Serializable data class NativeReviewWindow(val total:Int?=null,val limit:Int?=null,val hasMore:Boolean?=null,val nextCursor:String?=null)
@Serializable data class NativeReviewResponse(val success:Boolean=false,val data:NativeReviewArchiveData?=null,val pagination:NativeReviewWindow?=null)
@Serializable data class ReviewedProduct(val id:String?=null,val slug:String?=null,val name:String?=null)
interface NativeReviewArchiveApi{
    @GET("api/products/{key}") suspend fun product(@Path("key") key:String):Response<ApiEnvelope<ReviewedProduct>>
    @GET("api/products/{id}/reviews") suspend fun reviews(@Path("id") canonicalProductId:String,@QueryMap query:Map<String,String>):Response<NativeReviewResponse>
}
