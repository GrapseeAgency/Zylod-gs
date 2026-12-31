package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.data.api.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

/** Synthetic suffix only, never a card enrollment. Run against a fresh local DB. */
fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!
 require(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val json=Json{ignoreUnknownKeys=true};val f=json.parseToJsonElement(readln()).jsonObject
 val token=f.getValue("session").jsonPrimitive.content;val id=f.getValue("card").jsonPrimitive.content
 val calls=mutableListOf<String>()
 val client=OkHttpClient.Builder().retryOnConnectionFailure(false).followRedirects(false).addInterceptor { c->
     val r=c.request();calls+=r.method+" "+r.url.encodedPath;c.proceed(r.newBuilder().header("Authorization","Bearer "+token).build())
 }.build()
 val api=Retrofit.Builder().client(client).baseUrl(base+"/").addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
     .build().create(FinanceApi::class.java)
 suspend fun row():CardDto?{
     val r=api.cards();val body=r.body()?:error("No archive");check(r.isSuccessful && body.success && body.enrollment?.available==false)
     return (body.data?:error("Missing list")).singleOrNull{it.id==id}
 }
 val reviewed=row()!!;check(reviewed.last4=="0012")
 val result=removeReviewedReference(reviewed,{true},{row()}){ val written=api.deleteCard(id);check(written.isSuccessful) }
 check(result==RemovalResult.NoLongerListed && row()==null)
 check(calls==listOf("GET /api/cards","GET /api/cards","DELETE /api/cards/"+id,"GET /api/cards","GET /api/cards"))
 println("Real Android Retrofit: original masked 0012; one explicit DELETE; subsequent native reads returned an empty reference register.")
 client.connectionPool.evictAll();client.dispatcher.executorService.shutdown()
};kotlin.system.exitProcess(0)}
