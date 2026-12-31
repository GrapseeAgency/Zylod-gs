package com.zylod.wholesale.data.api
import java.io.IOException
import java.net.SocketException
import javax.net.ssl.SSLException
import okhttp3.*
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test

class ReviewedOwnerTransportTest{
 private fun run(method:String,mode:String):Pair<Int,Int?>{
   var n=0;var active=true
   val c=reviewedOwnerHttp("synthetic-local"){active}.newBuilder().addInterceptor{chain->
      n++;val req=chain.request();check(req.header("Authorization")=="Bearer synthetic-local")
      if(n==1&&mode!="429"){if(mode=="switch")active=false;if(mode=="tls")throw SSLException("synthetic transport");throw SocketException("synthetic stale read")}
      Response.Builder().request(req).protocol(Protocol.HTTP_1_1).code(if(mode=="429")429 else 200).message("fixture").body("fixture".toResponseBody()).build()
   }.build()
   val req=Request.Builder().url("http://127.0.0.1/never-open").method(method,if(method=="POST")"one deliberate write".toRequestBody()else null).build()
   val code=try{c.newCall(req).execute().use{it.code}}catch(_:IOException){null}
   c.connectionPool.evictAll();c.dispatcher.executorService.shutdown();return n to code
 }
 @Test fun singleRecoveryForReadOnlyTransportLoss(){assertEquals(2 to 200,run("GET","socket"));assertEquals(2 to 200,run("HEAD","socket"))}
 @Test fun noResendForWritesOrAuthorizationChange(){assertEquals(1 to null,run("POST","socket"));assertEquals(1 to null,run("DELETE","socket"));assertEquals(1 to null,run("GET","switch"))}
 @Test fun noRetryOnTlsOrRateLimit(){assertEquals(1 to null,run("GET","tls"));assertEquals(1 to 429,run("GET","429"))}
}
