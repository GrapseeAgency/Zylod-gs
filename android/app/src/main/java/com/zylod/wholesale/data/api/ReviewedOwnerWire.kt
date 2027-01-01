package com.zylod.wholesale.data.api
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
/** Exact conditional-write bodies: expected nullable values and explicit confirmation are part of the API contract. */
@OptIn(ExperimentalSerializationApi::class)
private val reviewedJson=Json{ignoreUnknownKeys=true;explicitNulls=true;encodeDefaults=true}
internal fun reviewedOwnerWire(base:String,token:String,allowed:()->Boolean):Retrofit=Retrofit.Builder().baseUrl(base.trimEnd('/')+"/")
 .client(reviewedOwnerHttp(token,allowed)).addConverterFactory(reviewedJson.asConverterFactory("application/json".toMediaType())).build()

/** A reviewed edit may follow minutes of local reading. Never send it down an idle socket left by the preceding preview.
 * Keep normal pooled reads. Use a fresh, no-retry connection for this one user decision, and recover by GET only. */
internal fun isolatedEditWire(base:String,token:String,allowed:()->Boolean):Retrofit{
 val reads=reviewedOwnerHttp(token,allowed)
 val calls=okhttp3.Call.Factory{request->
    val transport=if(request.method=="GET"||request.method=="HEAD")reads else reads.newBuilder()
       .connectionPool(okhttp3.ConnectionPool(0,1,java.util.concurrent.TimeUnit.SECONDS)).retryOnConnectionFailure(false).build()
    transport.newCall(request)
 }
 return Retrofit.Builder().baseUrl(base.trimEnd('/')+"/").callFactory(calls)
   .addConverterFactory(reviewedJson.asConverterFactory("application/json".toMediaType())).build()
}
