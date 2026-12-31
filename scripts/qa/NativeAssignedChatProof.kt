package com.zylod.wholesale.ui.delivery
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.UUID

fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val tokens=List(4){readln()};val mode=readln();val key=readln();val clients=mutableListOf<OkHttpClient>();val r=ShipmentRoute("o","s")
 fun wire(t:String):AssignedChatApi{val c=OkHttpClient.Builder().retryOnConnectionFailure(false).followRedirects(false).addInterceptor{x->x.proceed(x.request().newBuilder().header("Authorization","Bearer "+t).build())}.build();clients.add(c)
 return Retrofit.Builder().baseUrl(base+"/").client(c).addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(AssignedChatApi::class.java)}
 val buyer=wire(tokens[0]);val old=wire(tokens[1]);val replacement=wire(tokens[2]);val other=wire(tokens[3])
 val msg=MessageCommand("s","a","সিনথেটিক চালানের বাক্স গুনছি।")
 check(other.room("o","s").code()==404)
 if(mode=="before"){
    val empty=buyer.room("o","s").body()!!.data;check(empty.checked(r,"buyer")&&empty.conversationId==null&&empty.messages.isEmpty()&&empty.command(msg.text)==msg)
    check(buyer.original("o","s",key).code()==404)
    val filed=buyer.send("o",key,msg);check(filed.code()==201&&filed.body()!!.data.originalOf(r,"buyer",msg));val exact=filed.body()!!.data
    check(buyer.original("o","s",key).body()!!.data==exact&&buyer.send("o",key,msg).body()!!.data==exact)
    val d=old.room("o","s").body()!!.data;check(d.checked(r,"driver")&&d.messages==listOf(exact))
    val reply=d.command("চালকের পরীক্ষামূলক উত্তর।")!!;val dm=old.send("o",key,reply).body()!!.data;check(dm.originalOf(r,"driver",reply))
    val first=buyer.room("o","s",limit=1).body()!!.data;check(first.messages==listOf(dm)&&first.nextCursor!=null)
    val second=buyer.room("o","s",first.assignmentId,first.nextCursor,1).body()!!.data;check(second.messages==listOf(exact)&&second.nextCursor==null)
 }else{
    val archived=buyer.room("o","s","a").body()!!.data;check(archived.checked(r,"buyer","a")&&!archived.capabilities.canSend&&archived.messages.size==2)
    val recovered=buyer.original("o","s",key).body()!!.data;check(recovered.originalOf(r,"buyer",msg))
    check(buyer.send("o",UUID.randomUUID().toString(),msg).code()==409);check(replacement.room("o","s","a").code()==404);check(old.room("o","s","b").code()==404)
    val current=replacement.room("o","s").body()!!.data;check(current.checked(r,"driver")&&current.assignmentId=="b"&&current.messages.isEmpty())
    val h=buyer.history("o","s").body()!!.data;check(h.checked(r)&&h.items.map{it.assignmentId}==listOf("a"))
 }
 clients.forEach{it.connectionPool.evictAll();it.dispatcher.executorService.shutdown()};println("Native 076 "+mode+" assignment: exact recorded-only private chat and shipment history verified.")
};kotlin.system.exitProcess(0)}
