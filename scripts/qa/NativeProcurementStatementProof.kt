import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.finance.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

/** Owns only synthetic statement QA accounts on the loopback emulator fixture; all archive/document calls are GET. */
fun main()=runBlocking{
 val j=Json{ignoreUnknownKeys=true};val clients=mutableListOf<OkHttpClient>();val host="http://127.0.0.1:3187/"
 val login=OkHttpClient.Builder().followRedirects(false).build();clients.add(login)
 fun api(actor:String):CommercialStatementReads{
    require(actor in setOf("buyer","supplier"))
    val payload=buildJsonObject{put("email","statement-"+actor+"@example.invalid");put("password","DisposableStatementOnly-9!")}
    val token=login.newCall(Request.Builder().url(host+"api/auth/login").post(payload.toString().toRequestBody("application/json".toMediaType())).build()).execute().use{check(it.code==200);j.parseToJsonElement(it.body!!.string()).jsonObject.getValue("token").jsonPrimitive.content}
    val h=OkHttpClient.Builder().followRedirects(false).addInterceptor{q->check(q.request().url.host=="127.0.0.1"&&q.request().url.port==3187&&q.request().method=="GET")
        q.proceed(q.request().newBuilder().header("Authorization","Bearer "+token).build())}.build();clients.add(h)
    return Retrofit.Builder().baseUrl(host).client(h).addConverterFactory(j.asConverterFactory("application/json".toMediaType())).build().create(CommercialStatementReads::class.java)
 }
 try{val buyer=api("buyer");val seller=api("supplier")
    val one=buyer.statementArchive("partial","purchases",20,period="custom",from="2025-05-01",to="2025-05-01",orderNumber="QA-003").body()!!
    check(one.meta!!.totalMatching==1&&archivePage(emptyList(),one,false)!!.first.single().id=="QA-003")
    val none=buyer.statementArchive("paid","purchases",20,period="custom",from="2025-05-01",to="2025-05-01",orderNumber="QA-003").body()!!;check(none.meta!!.totalMatching==0&&none.data!!.isEmpty())
    check(buyer.statementArchive("all","purchases",20,period="custom",from="2025-05-01",to="2025-04-30").code()==400)
    val purchase=seller.commercialStatement("QA-046","purchases").body()!!.data!!
    val sold=seller.commercialStatement("QA-046","supplier").body()!!.data!!
    check(purchase.matches("QA-046",false)&&!purchase.matches("QA-046",true)&&purchase.grandTotal==37.25)
    check(sold.matches("QA-046",true)&&!sold.matches("QA-046",false)&&sold.grandTotal==12.25)
    val receipt=seller.commercialReceipt("QA-046","supplier").body()!!.data!!;check(receipt.matches("QA-046",true)&&receipt.items.size==1)
    check(seller.commercialStatement("QA-045","purchases").code()==404&&seller.commercialReceipt("QA-BUY-OTHER","supplier").code()==404)
    val ids=mutableSetOf<String>();var next:CommercialPosition?=null;var reads=0;var total=0
    do{val a=buyer.statementArchive("all","purchases",7,next?.nextCursor,next?.nextBefore,"all").body()!!;val pg=archivePage(emptyList(),a,false)!!
       check(pg.first.all{ids.add(it.id)});total=a.meta!!.totalMatching!!;next=pg.second;reads++}while(next!=null)
    check(ids.size==total&&reads>4)
    println("PASS native 118: "+total+" owner purchases traversed; exact Dhaka-day/number/status readers, dual-role buyer ৳37.25 vs seller ৳12.25 on the same order; cross-book detail and receipt rejected, no financial writes.")
 }finally{clients.forEach{it.dispatcher.executorService.shutdown();it.connectionPool.evictAll()}}
}
