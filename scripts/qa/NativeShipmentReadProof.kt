package com.zylod.wholesale.ui.delivery

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!;require(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val token=readln();val buyer=readln();val other=readln();val id=readln();val one=readln();val two=readln();val three=readln()
 val json=Json{ignoreUnknownKeys=true};val clients=mutableListOf<OkHttpClient>()
 fun client(t:String):ShipmentReadApi{val c=OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(false).addInterceptor{x->x.proceed(x.request().newBuilder().header("Authorization","Bearer "+t).build())}.build()
   clients+=c;return Retrofit.Builder().baseUrl(base+"/").client(c).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(ShipmentReadApi::class.java)}
 val api=client(token);val o=api.order(id).body()?.data?:error("no order");check(o.belongs(id,buyer)&&!o.belongs(id,"foreign")&&o.subOrders.size==3)
 check(marketShipmentContext(o,buyer,ShipmentRoute(id))==null&&marketShipmentContext(o,"foreign",ShipmentRoute(id,one))==null)
 val border=marketShipmentContext(o,buyer,ShipmentRoute(id,one))!!;check(border.shipmentId==one&&border.domesticReference=="QA-DOMESTIC-ONLY"&&border.lastMarketplaceEvent?.status=="packed");check(marketShipmentContext(o,buyer,ShipmentRoute(id,two))?.domesticReference==null)
 val l=api.live(id).body()?:error("no live response");val a=o.subOrders.single{it.id==one};val b=o.subOrders.single{it.id==two};val c=o.subOrders.single{it.id==three}
 check(o.position(a,l,0).kind==PositionKind.FRESH&&o.position(a,l,310000).kind==PositionKind.STALE)
 check(o.position(a,l,0).ping?.lat==23.8123&&o.position(b,l,0).ping==null&&o.position(b,l,0).kind==PositionKind.WAITING)
 check(o.position(c,l,0).kind==PositionKind.INACTIVE&&c.historicalReceipt()&&!a.historicalReceipt()&&a.scans().single().status=="packed")
 check(l.destination==null&&l.routing==null);val foreign=client(other);check(foreign.order(id).code() in setOf(403,404));check(foreign.live(id).code() in setOf(403,404))
 println("Selected original shipment only: owner read three separate legs, one actual fresh GPS aging to last-known, another assigned without position and one delivered with timed buyer acknowledgment; no invented map/route or private proof. Foreign buyer refused.")
 clients.forEach{it.connectionPool.evictAll();it.dispatcher.executorService.shutdown()}
};kotlin.system.exitProcess(0)}
