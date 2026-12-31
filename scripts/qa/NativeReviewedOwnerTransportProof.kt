package com.zylod.wholesale.data.api

import com.sun.net.httpserver.HttpServer
import java.io.IOException
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** An intentionally dropped response on a private loopback socket. Nothing is posted
 * to Zylod; demonstrate that a GET may reconnect while a committed POST is never resent. */
fun main(){
 val server=HttpServer.create(InetSocketAddress("127.0.0.1",0),0)
 val reads=AtomicInteger();val writes=AtomicInteger()
 server.createContext("/read"){x->check(x.requestHeaders.getFirst("Authorization")=="Bearer test-local")
   if(reads.incrementAndGet()==1)x.close()else{val b="original read".toByteArray();x.sendResponseHeaders(200,b.size.toLong());x.responseBody.use{it.write(b)}}}
 server.createContext("/one-filing"){x->check(x.requestMethod=="POST");x.requestBody.use{it.readBytes()};writes.incrementAndGet();x.close()}
 server.createContext("/original"){x->val b=("count:"+writes.get()).toByteArray();x.sendResponseHeaders(200,b.size.toLong());x.responseBody.use{it.write(b)}}
 server.start()
 val c=reviewedOwnerHttp("test-local"){true};val host="http://127.0.0.1:"+server.address.port
 try{
  check(c.newCall(Request.Builder().url(host+"/read").build()).execute().use{it.body!!.string()}=="original read"&&reads.get()==2)
  var lost=false;try{c.newCall(Request.Builder().url(host+"/one-filing").post("one".toRequestBody()).build()).execute().use{}}catch(_:IOException){lost=true}
  check(lost&&writes.get()==1);check(c.newCall(Request.Builder().url(host+"/original").build()).execute().use{it.body!!.string()}=="count:1"&&writes.get()==1)
  println("Loopback: one lost GET acknowledgement recovered on its second read; a lost committed POST ran once and its read-only original confirmed count one.")
 }finally{server.stop(0);c.connectionPool.evictAll();c.dispatcher.executorService.shutdown()}
}
