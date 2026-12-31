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
