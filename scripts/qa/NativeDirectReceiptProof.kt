package com.zylod.wholesale.ui.direct

import com.zylod.wholesale.data.api.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.UUID

/** Executed only by the isolated SQLite verification script. Credentials for this
 * random synthetic buyer enter via stdin; never a signed-in browser or live host. */
fun main() { runBlocking {
    val base=System.getenv("QA_BASE")!!
    require(Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base) && System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1")
    val j=Json{ignoreUnknownKeys=true};val f=j.parseToJsonElement(readln()).jsonObject
    fun field(key:String)=f.getValue(key).jsonPrimitive.content
    val http=OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(false).addInterceptor{chain->
        chain.proceed(chain.request().newBuilder().header("Authorization","Bearer "+field("session")).build())}.build()
    val retrofit=Retrofit.Builder().baseUrl(base+"/").client(http).addConverterFactory(j.asConverterFactory("application/json".toMediaType())).build()
    val port=retrofit.create(DirectOrderApi::class.java);val listing=retrofit.create(NativeSampleFilingApi::class.java)
    val id=field("product");val variant=field("variant")
    val wire=listing.listing(id).body()?.data?:error("Actual product could not be read");val product=j.decodeFromJsonElement(ProductDetailDto.serializer(),wire)
    val line=reviewedPdpLine(product,wire,"৫.২৫",variant)?:error("Fixture option is not purchasable")
    check(line.expectedUnitPrice==74.50 && line.expectedItem["bundleSize"]?.jsonPrimitive?.double==12.0)
    val address=DirectAddress(field("address"),field("revision"))
    val body=directBody(line,address,"cod",null,true)!!
    fun raw(text:String)=text.toRequestBody("application/json".toMediaType())
    val key=UUID.randomUUID().toString()
    check(port.receipt(key,raw(body)).code()==404)
    // An old price is a precondition, not authority to choose the charge.
    val wrong=directBody(line.copy(expectedUnitPrice=1.0),address,"cod",null,true)!!
    check(port.submit(UUID.randomUUID().toString(),raw(wrong)).code()==409)
    val write=port.submit(key,raw(body))
    check(write.code()==201){"Isolated first order status="+write.code()}
    val original=write.body()?.data?:error("No receipt")
    check(original.orderId?.isNotBlank()==true && original.paymentMethod=="cod" && original.paymentStatus=="unpaid" &&
        original.totalAmount==391.13 && original.shippingFee==0.0)
    check(port.receipt(key,raw(wrong)).code()==409)
    check(port.receipt(key,raw(body)).body()?.data==original)
    println("Verified actual Android Retrofit → direct reviewed-address → original receipt; exact 5.25 × 12-pack / BDT 391.13; COD unpaid; unknown receipt and changed price rejected.")
    http.connectionPool.evictAll();http.dispatcher.executorService.shutdown()
}
    // Standalone QA CLI: do not wait for Retrofit/OkHttp connection-pool idle time.
    kotlin.system.exitProcess(0)
}
