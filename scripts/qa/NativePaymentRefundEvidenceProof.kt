import com.zylod.wholesale.ui.finance.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.File

/** Reads synthetic fixture tokens from private, local files; never logs or persists them. */
fun main(args:Array<String>)=runBlocking{
 val json=Json{ignoreUnknownKeys=true};val clients=mutableListOf<OkHttpClient>()
 fun api(port:Int,path:String,actor:String):OwnerMoneyEvidenceApi{
    val pattern=if(port==3377)"/tmp/zylod-attempt-evidence-" else "/tmp/zylod-refund-evidence-"
    require(path.startsWith(pattern)&&path.endsWith("/actors.json") && File(path).canonicalPath==path)
    val t=json.parseToJsonElement(File(path).readText()).jsonObject.getValue(actor).jsonPrimitive.content
    val h=OkHttpClient.Builder().addInterceptor { req->check(req.request().method=="GET" && req.request().url.host=="127.0.0.1")
        req.proceed(req.request().newBuilder().header("Authorization","Bearer "+t).build()) }.build();clients.add(h)
    return Retrofit.Builder().baseUrl("http://127.0.0.1:"+port+"/").client(h).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(OwnerMoneyEvidenceApi::class.java)
 }
 try{
    val attempt=api(3377,args[0],"owner");val other=api(3377,args[0],"another")
    val row=attempt.attempt("rep","po-owner").body()!!.data
    check(row.valid("rep","po-owner") && row.evidenceState=="manual_report_rejected" && row.orderStatus=="paid" && row.bankDeclineReason==null && row.reviewedAt!=null)
    check(attempt.attempt("gw",null).body()!!.data.evidenceState=="gateway_failure_recorded")
    check(attempt.attempt("undated",null).body()!!.data.evidenceState=="failure_source_unconfirmed")
    check(other.attempt("rep",null).code()==404 && attempt.attempt("rep","po-another").code()==404)
    val ids=mutableSetOf<String>();var cursor:String?=null;var total=0
    do{val page=attempt.attempts("pending","po-owner",7,cursor).body()!!;check(page.success&&page.meta.valid(page.data.size));total=page.meta.total
        page.data.forEach { check(it.valid(orderScope="po-owner",view="pending")&&ids.add(it.id)) };cursor=page.meta.nextCursor}while(cursor!=null)
    check(ids.size==total && total>45 && row.id !in ids)
    val refund=api(3378,args[1],"owner");val foreign=api(3378,args[1],"another")
    val paid=refund.refund("refund-3","order-owner","return-owner").body()!!.data
    check(paid.valid("refund-3","order-owner","return-owner") && paid.externalTransferEvidence!=null && !paid.bankArrivalConfirmed && paid.walletCreditEvidence==null)
    for(id in listOf("refund-4","refund-5")){val r=refund.refund(id,null,"return-owner").body()!!.data;check(r.valid(id)&&r.externalTransferEvidence==null)}
    check(foreign.refund("refund-3",null,null).code()==404 && refund.refund("refund-3","order-owner","return-another").code()==404)
    val refunds=mutableSetOf<String>();var rt=0
    do{val page=refund.refunds("order-owner","return-owner",7,cursor).body()!!;check(page.success&&page.meta.valid(page.data.size));rt=page.meta.total
        page.data.forEach {check(it.valid(orderScope="order-owner",returnScope="return-owner")&&refunds.add(it.id))};cursor=page.meta.nextCursor}while(cursor!=null)
    check(rt==refunds.size && rt>45)
    println("PASS native 113–115: "+total+" pending references and "+rt+" scoped refunds traversed; original manual rejection under paid order; undated vs gateway failure; exact attestation vs no match; foreign order, return and owner refused. GET-only client.")
 }finally{clients.forEach{it.dispatcher.executorService.shutdown();it.connectionPool.evictAll()}}
}
