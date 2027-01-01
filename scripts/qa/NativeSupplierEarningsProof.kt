import com.zylod.wholesale.ui.finance.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.File

fun main(args:Array<String>)=runBlocking{
 val path=args.single();val file=File(path);require(file.canonicalPath==path && Regex("/tmp/zylod-earnings-evidence-[A-Za-z0-9_-]+/actors[.]json").matches(path))
 val json=Json{ignoreUnknownKeys=true};val actors=json.parseToJsonElement(file.readText()).jsonObject
 val clients=mutableListOf<OkHttpClient>()
 fun api(actor:String):SupplierEarningsApi{
    val t=actors.getValue(actor).jsonPrimitive.content
    val h=OkHttpClient.Builder().addInterceptor{req->require(req.request().url.host=="127.0.0.1" && req.request().method=="GET")
        req.proceed(req.request().newBuilder().header("Authorization","Bearer "+t).build())}.build();clients.add(h)
    return Retrofit.Builder().baseUrl("http://127.0.0.1:3381/").client(h).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(SupplierEarningsApi::class.java)
 }
 try{
    val a=api("seller");val w=EarningsWindow("custom","2026-12-10","2026-12-10")
    val v=a.earnings(w.mode,w.from,w.to).body()!!.data
    check(v.valid(w) && v.bookedOrderCount==1 && v.bookedShipmentCount==2 && v.bookedGoodsAndFreight.total==22.25)
    check(v.postedWalletReleases.knownAmount==7.25 && v.postedWalletReleases.total==null && v.postedWalletReleases.unknownCount==2)
    check(v.current.walletState=="incompatible" && v.current.walletCurrency=="USD" && v.current.spendableBDT==null && v.current.buyerHoldBDT==65.01 && v.current.supplierHoldBDT==55.01)
    check(v.dailyBooked.single().total==22.25 && v.dailyBooked.single().recordCount==2)
    check(v.recordedExternalPayouts.knownAmount==2.05 && v.recordedExternalPayouts.total==null && !v.bankArrivalConfirmed && supplierReportCsv(v,w).contains("7.25,,3,2"))
    val whole=a.earnings("all",null,null).body()!!.data;check(whole.valid(EarningsWindow("all")) && whole.dailyBooked.size==7)
    val filter=a.statements(null,"ORDER-split").body()!!.data;check(filter.valid(null,"ORDER-split") && filter.items.single().id=="split" && filter.totalShipmentCount==2)
    val exact=a.statements("split",null).body()!!.data.items.single();check(exact.valid("split") && exact.netPayout==7.25 && exact.walletEntryId=="good")
    val old=a.statements("prior",null).body()!!.data.items.single();check(old.netPayout==null && old.walletEntryId==null && old.status=="evidence_incomplete")
    val day=EarningsWindow("custom","2026-11-16","2026-11-16")
    for((e,count) in listOf("held_record" to 22,"released_record" to 8,"posted_bdt" to 9,"no_record" to 30)){
       val picked=SettlementSelection(e,day);var cursor:String?=null;val found=mutableSetOf<String>()
       do{ val rr=a.statements(null,null,5,cursor,e,day.mode,day.from,day.to);check(rr.isSuccessful)
           val pg=rr.body()!!.data;check(pg.valid(null,null,picked) && pg.totalOrderCount==count)
           pg.items.forEach{check(found.add(it.id))};cursor=pg.nextCursor
       }while(cursor!=null)
       check(found.size==count);if(e=="no_record")check("scope-32" !in found && "scope-33" !in found)
    }
    check(a.statements("split",null,evidence="no_record",period=w.mode,from=w.from,to=w.to).body()!!.data.items.isEmpty())
    val ids=mutableSetOf<String>();var next:String?=null;var total=0
    do{val page=a.statements(null,null,1,next).body()!!.data;check(page.valid(null,null));total=page.totalOrderCount
       page.items.forEach { check(ids.add(it.id)) };next=page.nextCursor}while(next!=null);check(ids.size==total && "split" in ids && "prior" in ids)
    check(api("buyer").earnings("month",null,null).code()==403);check(api("missing").statements(null,null).code()==403)
    check(api("other").statements("split",null).body()!!.data.items.isEmpty())
    println("PASS native 116/117/139: exact Dhaka day, one order/two shipments, 22.25 booked; 7.25 confirmed wallet portion; unknown total and actual USD denomination preserved; true daily bins and exact ledger entry; supplier scoping and local CSV with unresolved amounts blank. GET only.")
 }finally{clients.forEach{it.dispatcher.executorService.shutdown();it.connectionPool.evictAll()}}
}
