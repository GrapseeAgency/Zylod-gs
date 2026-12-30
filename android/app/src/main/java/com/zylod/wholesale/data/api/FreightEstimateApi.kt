package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

/** Unlike legacy directory DTOs, an omitted price/count never becomes a free option. */
interface FreightEstimateApi {
    @GET("api/shipping/quote") suspend fun quote(@Query("district") district:String,@Query("weightKg") weight:Double,
        @Query("subtotal") subtotal:Double?):Response<FreightEstimateEnvelope>
}
@Serializable data class FreightEstimateEnvelope(val success:Boolean=false,val district:String?=null,val weightKg:Double?=null,
    val subtotal:Double?=null,val count:Int?=null,val data:List<FreightRateRecord>?=null)
@Serializable data class FreightRateRecord(val rateId:String?=null,val zoneId:String?=null,val methodId:String?=null,
    val methodName:String?=null,val methodDescription:String?=null,val zoneName:String?=null,val estimatedDays:String?=null,
    val price:Double?=null,val basePrice:Double?=null,val freeShipping:Boolean?=null,val freeAbove:Double?=null)
