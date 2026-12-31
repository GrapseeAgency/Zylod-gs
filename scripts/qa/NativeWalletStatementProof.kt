import com.zylod.wholesale.ui.wallet.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

fun main(args:Array<String>)=runBlocking{
 val (base,token,owner,phase)=args.toList();require(base.matches(Regex("http://127[.]0[.]0[.]1:[0-9]+")));val role=if(owner=="w-native-peer")"supplier" else "buyer"
 val http=OkHttpClient.Builder().addInterceptor{it.proceed(it.request().newBuilder().header("Authorization","Bearer "+token).build())}.build()
 val api=Retrofit.Builder().baseUrl(base+"/").client(http).addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(OwnerWalletApi::class.java)
 val a=api.wallet();val b=api.breakdown();check(a.isSuccessful&&b.isSuccessful);val v=requireNotNull(a.body()).data;check(v==b.body()?.data&&v.validFor(owner,role)&&!v.validFor("other-tenant",role));when(phase){
  "unopened"->check(v.walletState=="not_opened"&&v.id==null&&v.availableBalance==null&&v.buyerHeld==65.01&&v.supplierHeld==55.01)
  "foreign"->check(v.walletState=="incompatible"&&v.currency=="USD"&&v.recordedBalance==130.02&&v.availableBalance==null)
  "recorded"->{check(v.walletState=="recorded"&&v.availableBalance==10.0&&v.reservedForWithdrawal==120.02&&v.recentTransactions.size==4);check(v.ledger.credits==PostedMeasure("BDT",10.25,1,2,null));check(v.ledger.debits?.total==4.03);check(v.recentTransactions.single{it.id=="unstamped-native"}.currency==null&&v.recentTransactions.single{it.id=="older-paid-native"}.currency=="BDT");check(v.escrow.buyer.held==PostedMeasure("BDT",12.25,1,1,null));check(v.escrow.supplier.held.total==17.0)}
  "peer"->check(v.walletState=="not_opened"&&v.recentTransactions.isEmpty()&&v.escrow.supplier.held.unknownCount==1&&v.escrow.supplier.held.knownAmount==12.25&&v.escrow.buyer.held.total==17.0)
  "bad"->check(v.walletState=="unavailable"&&v.availableBalance==null&&v.recordedBalance==null&&v.reservedForWithdrawal==120.02)
  else->error("phase")
 }
 http.dispatcher.executorService.shutdown();http.connectionPool.evictAll()
}
