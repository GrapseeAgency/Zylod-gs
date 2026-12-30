package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.http.GET
import retrofit2.http.Query

@Serializable data class HomeOfferProgram(val available:Boolean?=null)
@Serializable data class HomeOfferWindow(val success:Boolean=false,val data:DealsData?=null,val program:HomeOfferProgram?=null)
interface HomeOffersReadApi{
    @GET("api/deals") suspend fun offers(@Query("type")type:String="all",@Query("limit")limit:Int=8):HomeOfferWindow
}
