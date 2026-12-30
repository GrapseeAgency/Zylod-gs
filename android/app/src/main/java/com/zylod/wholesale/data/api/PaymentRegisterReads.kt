package com.zylod.wholesale.data.api
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.Query

interface PaymentRegisterReads{
    @GET("api/payments/history") suspend fun paymentRegister(@Query("paging")paging:String="cursor",@Query("limit")limit:Int=20,
        @Query("cursor")cursor:String?=null,@Query("before")before:String?=null,@Query("status")status:String?=null,
        @Query("method")method:String?=null,@Query("from")from:String?=null,@Query("to")to:String?=null):Response<PaymentRegisterPage>
    @GET("api/payments/history/{id}") suspend fun ownPaymentRecord(@Path("id")id:String):Response<ApiEnvelope<PaymentHistoryRowDto>>
}
@Serializable data class PaymentRegisterMeta(val total:Int=-1,val hasMore:Boolean=false,val nextCursor:String?=null,val nextBefore:String?=null,val scope:String?=null)
@Serializable data class PaymentRegisterPage(val success:Boolean=false,val data:List<PaymentHistoryRowDto>?=null,val meta:PaymentRegisterMeta?=null)
