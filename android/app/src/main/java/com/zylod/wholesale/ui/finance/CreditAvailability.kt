package com.zylod.wholesale.ui.finance

import kotlinx.serialization.json.*
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Streaming

/** A transport fault or legacy 200 is not underwriting evidence. There is deliberately no writer. */
internal enum class CreditAvailability { Loading, Login, Denied, Hidden, Limited, Unavailable, Unverified, ReadError }
internal interface CreditStatusApi{
    @Streaming @GET("api/credits/score") suspend fun score():Response<ResponseBody>
    @Streaming @GET("api/credits/limit") suspend fun facility():Response<ResponseBody>
}
internal fun creditAvailability(status:Int,code:String?)=when{
    status==401->CreditAvailability.Login;status==403->CreditAvailability.Denied;status==404->CreditAvailability.Hidden
    status==429->CreditAvailability.Limited;status==503 && code=="CREDIT_UNAVAILABLE"->CreditAvailability.Unavailable
    status in 200..299->CreditAvailability.Unverified;else->CreditAvailability.ReadError
}
internal fun readCreditAvailability(res:Response<ResponseBody>,json:Json):CreditAvailability{
    res.body()?.close()
    val code=res.errorBody()?.use{body->runCatching{
       if(body.contentLength()>8192)return@runCatching null
       val bytes=body.byteStream().use{input->val out=java.io.ByteArrayOutputStream();val block=ByteArray(1024)
          while(true){val n=input.read(block);if(n<0)break;require(n>0 && out.size()+n<=8192);out.write(block,0,n)};out.toByteArray()}
       json.parseToJsonElement(bytes.toString(Charsets.UTF_8)).jsonObject["code"]?.jsonPrimitive?.content
    }.getOrNull()}
    return creditAvailability(res.code(),code)
}
