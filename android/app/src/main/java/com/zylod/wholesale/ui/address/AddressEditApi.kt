package com.zylod.wholesale.ui.address

import retrofit2.Response
import retrofit2.http.*

internal interface AddressEditApi {
 @GET("api/addresses") suspend fun book():Response<AddressBookWire>
 @POST("api/addresses/filings") suspend fun file(@Header("Idempotency-Key") key:String,@Body body:AddressActionWire):Response<AddressReceiptWire>
}
