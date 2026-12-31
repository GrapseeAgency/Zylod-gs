package com.zylod.wholesale.data.api

import java.io.IOException
import java.net.ProtocolException
import java.net.SocketTimeoutException
import java.security.cert.CertificateException
import javax.net.ssl.SSLException
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response

/** Recovery for stale pooled sockets on reads. Never repeat a mutation: for interrupted
 * filings the feature must use its explicit, original-key read endpoint instead. */
internal class ReviewedOwnerRead(private val authorized:()->Boolean):Interceptor{
 override fun intercept(chain:Interceptor.Chain):Response{
    val req=chain.request()
    fun allowed(){if(chain.call().isCanceled()||!authorized())throw IOException("Account read no longer current")}
    allowed()
    try{return chain.proceed(req)}catch(e:IOException){
       if(req.method !in setOf("GET","HEAD")||req.body!=null||e is ProtocolException||e is SSLException||
            e.cause is CertificateException||e is java.io.InterruptedIOException&&e !is SocketTimeoutException)throw e
       allowed()
       return chain.proceed(req)
    }
 }
}
internal fun reviewedOwnerHttp(token:String,authorized:()->Boolean):OkHttpClient=OkHttpClient.Builder()
 .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
 .addInterceptor(ReviewedOwnerRead(authorized)).addInterceptor{chain->
    if(!authorized())throw IOException("Account request no longer current")
    chain.proceed(chain.request().newBuilder().header("Authorization","Bearer "+token).build())
 }.build()
