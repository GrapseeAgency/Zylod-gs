package com.zylod.wholesale.ui.delivery
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.UUID

fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!;require(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val who=readln();val other=readln();val orderId=readln();val ship=readln();val sibling=readln();val r=ShipmentRoute(orderId,ship)
 val clients=mutableListOf<OkHttpClient>();val json=Json{ignoreUnknownKeys=true}
 fun wire(t:String):DecisionApi{val c=OkHttpClient.Builder().retryOnConnectionFailure(false).followRedirects(false).addInterceptor{x->x.proceed(x.request().newBuilder().header("Authorization","Bearer "+t).build())}.build();clients.add(c)
  return Retrofit.Builder().baseUrl(base+"/").client(c).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(DecisionApi::class.java)}
 val api=wire(who);val foreign=wire(other)
 check(foreign.feedback(orderId,ship).code()==404&&foreign.goods(orderId,ship).code()==404)
 val before=api.feedback(orderId,ship).body()!!.data;check(before.checked(r)&&before.eligibility.canFile)
 check(api.feedback(orderId,sibling).body()!!.data.eligibility.canFile==false)
 val key=UUID.randomUUID().toString();check(api.feedback(orderId,ship,key).code()==404)
 val stars=ServiceStars(ship,4,3,5,"Private synthetic service feedback")
 val f=api.fileFeedback(orderId,key,stars);check(f.code()==201);val stored=f.body()!!.data;check(stored.checked(r)&&stored.receipt!!.matches(stars))
 check(api.feedback(orderId,ship,key).body()!!.data.receipt==stored.receipt);check(api.fileFeedback(orderId,key,stars.copy(deliveryRating=2)).code()==409)
 val first=api.goods(orderId,ship).body()!!.data;check(first.checked(r));val cloth=first.lines.single{it.purchaseBasis?.bundleSize==1.125};val trim=first.lines.single{it.orderItemId!=cloth.orderItemId}
 val filing=first.decision(mapOf(cloth.orderItemId to "১.২৫",trim.orderItemId to "০"),true)!!;val kg=UUID.randomUUID().toString()
 check(api.original(orderId,ship,kg).code()==404)
 val g=api.fileGoods(orderId,kg,filing);check(g.code()==201);val measured=g.body()!!.data;check(measured.matches(first,filing))
 check(api.original(orderId,ship,kg).body()!!.data==measured)
 check(api.fileGoods(orderId,UUID.randomUUID().toString(),filing).code()==409)
 val second=api.goods(orderId,ship).body()!!.data
 val rest=second.decision(mapOf(cloth.orderItemId to "২.২৫",trim.orderItemId to "১.৫০"),true)!!
 val next=api.fileGoods(orderId,UUID.randomUUID().toString(),rest);check(next.code()==201&&next.body()!!.data.matches(second,rest))
 check(api.original(orderId,ship,null,1).body()!!.data==measured)
 check(!api.goods(orderId,ship).body()!!.data.eligibility.canFile)
 println("Native 074/077: real privately filed rating and exact original receipt; 1.25 out of 2.25 original 1.125kg packs then exact remaining cumulative measurement, untouched line zero, stale revision 409, original history retained, sibling and foreign owner rejected.")
 clients.forEach{it.connectionPool.evictAll();it.dispatcher.executorService.shutdown()}
};kotlin.system.exitProcess(0)}
