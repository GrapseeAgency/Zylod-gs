package com.zylod.wholesale.ui.checkout

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

/** Run only with local disposable API personas, never a real payment/order. */
fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!;require(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val owner=readln();val token=readln();val stranger=readln()
 val wallet=readln();val cod=readln();val legacy=readln();val manual=readln()
 val clients=mutableListOf<OkHttpClient>()
 fun port(t:String):ConfirmationApi{
   val c=OkHttpClient.Builder().retryOnConnectionFailure(false).followRedirects(false).addInterceptor{i->i.proceed(i.request().newBuilder().header("Authorization","Bearer "+t).build())}.build();clients+=c
   return Retrofit.Builder().baseUrl(base+"/").client(c).addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(ConfirmationApi::class.java)
 }
 val api=port(token)
 for ((id,kind) in listOf(wallet to ConfirmationMoney.PAID,cod to ConfirmationMoney.COD_UNPAID,legacy to ConfirmationMoney.UNCONFIRMED,manual to ConfirmationMoney.MANUAL_PENDING)){
    val res=api.read(id);check(res.code()==200){"Read "+res.code()};val d=res.body()?.takeIf{it.success}?.data?:error("missing order")
    check(d.belongs(id,owner)&&!d.belongs(id,"different-buyer")&&d.evidence().kind==kind){"Unexpected evidence for "+kind}
    if(id==wallet){val p=d.evidence().matched.single();check(p.walletDebitEvidence?.amount==19.06&&d.totalAmount==19.06&&d.subOrders.size==1)}
    if(id==legacy||id==manual)check(d.evidence().matched.isEmpty())
 }
 check(port(stranger).read(wallet).code() in setOf(403,404))
 check(api.read("nonexistent-native-051-local").code()==404)
 println("Native 051: actual wallet debit and unpaid COD stayed separate; old paid flag and pending manual reference did not become verified payments. Read-only buyer scope, foreign buyer rejection and missing record passed.")
 clients.forEach{it.connectionPool.evictAll();it.dispatcher.executorService.shutdown()}
};kotlin.system.exitProcess(0)}
