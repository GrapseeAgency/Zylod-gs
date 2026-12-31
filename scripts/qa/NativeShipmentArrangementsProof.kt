package com.zylod.wholesale.ui.delivery
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.UUID
import java.time.*
fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&base.matches(Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}")))
 val tokens=List(4){readln()};val phase=readln();val ak=readln();val wk=readln();val bk=readln();val r=ShipmentRoute("o","s");val clients=mutableListOf<OkHttpClient>();val json=Json{ignoreUnknownKeys=true}
 fun wire(t:String):ArrangementApi{val c=OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(false).addInterceptor{x->x.proceed(x.request().newBuilder().header("Authorization","Bearer "+t).build())}.build();clients.add(c)
 return Retrofit.Builder().baseUrl(base+"/").client(c).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(ArrangementApi::class.java)}
 val buyer=wire(tokens[0]);val d=wire(tokens[1]);val newer=wire(tokens[2]);val other=wire(tokens[3]);val now=System.currentTimeMillis()
 fun time(delta:Long)=dhakaInput.format(Instant.ofEpochMilli(now+delta).atZone(ZoneId.of("Asia/Dhaka")))
 check(other.attempts("o","s").code()==404&&other.windows("o","s").code()==404)
 if(phase=="before"){
   val aa=d.attempts("o","s").body()!!.data;val ba=buyer.attempts("o","s").body()!!.data
   check(aa.checked(r,"driver")&&ba.checked(r,"buyer")&&!ba.capabilities.canFile&&ba.attempts.isEmpty())
   val cmd=aa.command(r,"receiving_site_closed",time(-60000),now)!!;check(d.priorAttempt("o","s",ak).code()==404&&buyer.fileAttempt("o",ak,cmd).code()==403)
   val sent=d.fileAttempt("o",ak,cmd);check(sent.code()==201);val row=sent.body()!!.data;check(row.checked(r)&&row.reason==cmd.reason&&whenMs(row.attemptedAt)==whenMs(cmd.attemptedAt))
   check(d.priorAttempt("o","s",ak).body()!!.data==row&&d.fileAttempt("o",ak,cmd).body()!!.data==row)
   check(buyer.attempts("o","s").body()!!.data.attempts.single()==row&&buyer.attempts("o","sibling").body()!!.data.attempts.isEmpty())
   val db=d.windows("o","s").body()!!.data;check(db.checked(r,"driver")&&db.offers.isEmpty());val request=db.offer(r,time(8*3600000L),time(9*3600000L),now)!!
   check(d.priorSlot("o","s",wk).code()==404);val one=d.fileSlot("o",wk,request);check(one.code()==201&&one.body()!!.data.originalOf(r,request))
   val available=buyer.windows("o","s").body()!!.data;val offer=available.offers.single();val book=available.book(r,offer,now)!!
   check(buyer.priorSlot("o","s",bk).code()==404);val booked=buyer.fileSlot("o",bk,book);check(booked.code()==201&&booked.body()!!.data.originalOf(r,book))
   val exact=booked.body()!!.data;check(buyer.fileSlot("o",bk,book).body()!!.data==exact&&buyer.priorSlot("o","s",bk).body()!!.data==exact)
   check(buyer.fileSlot("o",UUID.randomUUID().toString(),book).code()==409)
   val newOffer=db.offer(r,time(10*3600000L),time(11*3600000L),now)!!;check(d.fileSlot("o",UUID.randomUUID().toString(),newOffer).code()==201)
   val newPage=buyer.windows("o","s").body()!!.data;check(newPage.currentBooking==exact);val replacement=newPage.book(r,newPage.offers.single(),now)!!
   check(replacement["previousBookingId"]!!.jsonPrimitive.content==exact.id);val next=buyer.fileSlot("o",UUID.randomUUID().toString(),replacement).body()!!.data;check(next.originalOf(r,replacement))
   val history=buyer.history("o","s").body()!!.data;check(history.checked(r)&&history.items.map{it.id}==listOf(next.id,exact.id))
 }else{
   check(d.priorAttempt("o","s",ak).body()!!.data.checked(r));check(d.priorSlot("o","s",wk).body()!!.data.kind=="offer")
   check(buyer.priorSlot("o","s",bk).body()!!.data.kind=="booking");check(newer.attempts("o","s").body()!!.data.attempts.isEmpty())
   val c=buyer.windows("o","s").body()!!.data;check(c.checked(r,"buyer")&&c.assignmentId=="b"&&c.currentBooking==null)
   check(buyer.history("o","s").body()!!.data.items.size==2)
 }
 clients.forEach{it.connectionPool.evictAll();it.dispatcher.executorService.shutdown()};println("Native 079/080 "+phase+" assignment: driver-reported attempt, versioned accepted windows and original history correct.")
};kotlin.system.exitProcess(0)}
