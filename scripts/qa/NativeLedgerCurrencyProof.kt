import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.finance.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

fun main(args:Array<String>)=runBlocking{
 val (base,token,other)=args.toList();require(base.matches(Regex("http://127[.]0[.]0[.]1:[0-9]+")))
 val http=OkHttpClient.Builder().addInterceptor{val req=it.request();val header=if(req.header("Authorization")!=null)req else req.newBuilder().header("Authorization","Bearer "+token).build();it.proceed(header)}.build()
 val peer=http.newBuilder().addInterceptor{it.proceed(it.request().newBuilder().header("Authorization","Bearer "+other).build())}.build()
 fun wire(h:OkHttpClient)=Retrofit.Builder().baseUrl(base+"/").client(h).addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(WalletApi::class.java)
 val a=wire(http);val first=a.ledgerPage(limit=2);check(first.isSuccessful);val (rows,page)=requireNotNull(ledgerPageResult(emptyList(),requireNotNull(first.body()?.data)));val p=requireNotNull(page)
 val (all,next)=requireNotNull(ledgerPageResult(rows,requireNotNull(a.ledgerPage(limit=5,after=p.id,before=p.before).body()?.data)));check(next==null&&all.size==4)
 for(row in all){val d=requireNotNull(a.transaction(requireNotNull(row.id)).body()?.data);check(row.currency==originalPostingCurrency(d.currency,d.currencySource));when(row.id){
 "native-posted"->check(row.currency=="BDT"&&row.currencySource=="posting"&&d.evidence?.basis=="credited_topup"&&d.paymentMethod=="bank_transfer")
 "native-legacy-payment"->check(row.currency=="BDT"&&row.currencySource=="order_debit")
 "native-missing"->check(row.currency==null&&row.currencySource=="not_recorded"&&d.evidence?.basis=="wallet_record_only"&&d.paymentMethod==null&&d.fee==null)
 "native-conflict"->check(row.currency==null&&row.currencySource=="conflicting"&&d.paymentMethod==null&&d.evidence?.settledAt==null)
 else->error("unexpected")
 }}
 check(wire(peer).transaction("native-posted").code()==404)
 http.connectionPool.evictAll();http.dispatcher.executorService.shutdown()
}
