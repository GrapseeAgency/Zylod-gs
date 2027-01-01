package com.zylod.wholesale.data.api

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.runBlocking
import okhttp3.ResponseBody
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.POST

class ReviewedEditConnectionTest{
 interface LocalRecord{@GET("record")suspend fun read():Response<ResponseBody>;@POST("record")suspend fun confirm():Response<ResponseBody>}
 @Test fun previewAndEditDoNotShareIdleSocketAndLostReplyNeverResubmits()=runBlocking{
   val n=AtomicInteger();val source=mutableListOf<Int>();val server=HttpServer.create(InetSocketAddress("127.0.0.1",0),0)
   server.createContext("/record"){e->synchronized(source){source.add(e.remoteAddress.port)};if(e.requestMethod=="POST"){n.incrementAndGet();e.close()}else{val bytes="disposable record".toByteArray();e.sendResponseHeaders(200,bytes.size.toLong());e.responseBody.use{it.write(bytes)};e.close()}}
   server.start();try{
     val api=isolatedEditWire("http://127.0.0.1:"+server.address.port,"synthetic-session"){true}.create(LocalRecord::class.java)
     assertTrue(api.read().body()!!.use{it.string()=="disposable record"});assertTrue(runCatching{api.confirm()}.isFailure)
     assertTrue(api.read().body()!!.use{it.string()=="disposable record"});assertEquals(1,n.get());val observed=synchronized(source){source.toList()};assertEquals(3,observed.size);assertNotEquals(observed[0],observed[1])
   }finally{server.stop(0)}
 }
}
