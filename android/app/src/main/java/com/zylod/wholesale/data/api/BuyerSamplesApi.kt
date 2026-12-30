package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.Path
import retrofit2.http.Query

interface BuyerSamplesApi {
    @GET("api/samples") suspend fun list(@Query("sampleId") id:String?=null,@Query("productId") productId:String?=null,
        @Query("status") status:String?=null,@Query("limit") limit:Int=30,@Query("cursor") cursor:String?=null):Response<BuyerSamplesEnvelope>
    @PATCH("api/samples/{id}") suspend fun change(@Path("id") id:String,@Body payload:BuyerSampleAction):Response<BuyerSampleActionEnvelope>
}
@Serializable data class BuyerSamplesEnvelope(val success:Boolean=false,val data:BuyerSamplesData?=null,val pagination:SupplierArchivePosition?=null)
@Serializable data class BuyerSamplesData(val samples:List<BuyerSampleRecord> = emptyList())
@Serializable data class BuyerSampleProduct(val id:String?=null,val name:String?=null,val supplierName:String?=null)
@Serializable data class BuyerSampleTerms(val productId:String?=null,val productName:String?=null,val productSku:String?=null,
    val selection:String?=null,val variantId:String?=null,val variantName:String?=null,val variantValue:String?=null,val variantSku:String?=null,
    val unit:String?=null,val baseUnit:String?=null,val bundleSize:Double?=Double.NaN)
@Serializable data class BuyerSampleAddress(val label:String?=null,val addressLine1:String?=null,val addressLine2:String?=null,
    val city:String?=null,val district:String?=null,val postalCode:String?=null,val country:String?=null,
    val companyName:String?=null,val contactName:String?=null,val contactPhone:String?=null)
@Serializable data class BuyerSampleRecord(val id:String,val quantity:Double?=null,val status:String?=null,val samplePrice:Double?=null,
    val declaredValueStatus:String?=null,val valueDeclarationEvidence:String?=null,val itemEvidence:String?=null,
    val requestedItem:BuyerSampleTerms?=null,val product:BuyerSampleProduct?=null,val addressEvidence:String?=null,
    val shippingAddress:BuyerSampleAddress?=null,val createdAt:String?=null)
@Serializable data class BuyerSampleAction(val action:String)
@Serializable data class BuyerSampleActionRecord(val id:String,val status:String)
@Serializable data class BuyerSampleActionResult(val sample:BuyerSampleActionRecord?=null)
@Serializable data class BuyerSampleActionEnvelope(val success:Boolean=false,val data:BuyerSampleActionResult?=null)
