import com.zylod.wholesale.ui.wallet.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.File
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
fun main(args:Array<String>)=runBlocking{
 val (base,token,phase,path)=args.toList();require(base.matches(Regex("http://127[.]0[.]0[.]1:[0-9]+"))&&path.startsWith("/tmp/zylod-native-funding-"));val owner="native-funding-owner"
 val json=Json{ignoreUnknownKeys=true};val h=OkHttpClient.Builder().addInterceptor{it.proceed(it.request().newBuilder().header("Authorization","Bearer "+token).build())}.build();val a=Retrofit.Builder().baseUrl(base+"/").client(h).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(FundingApi::class.java);val mark:(String,String,Boolean)->String?={k,r,_->Mac.getInstance("HmacSHA256").apply{init(SecretKeySpec(ByteArray(32){7},"HmacSHA256"))}.doFinal((k+":"+r).toByteArray()).joinToString(""){"%02x".format(it)}}
 val v=requireNotNull(a.eligibility().body()).data
 when(phase){
 "file"->{check(v.valid(owner,"buyer")&&v.available&&!v.hostedPayment.available);val f=FrozenFunding.create(v,"bank_transfer","৫০.২৫","NATIVE-SEED-7312",mark)!!;check(a.original(f.key).code()==404)
  val first=a.archive("all",limit=20).body()!!.data;check(first.valid(owner,"all")&&first.nextCursor!=null);val rest=a.archive("all",first.nextCursor,10).body()!!.data;check((first.records+rest.records).map{it.id}.distinct().size==23);check(a.file(f.key,f.reviewed("NATIVE-SEED-7312",mark)!!).code()==201);File(path).writeText(json.encodeToString(FrozenFunding.serializer(),f));check(!File(path).readText().contains("NATIVE-SEED-7312"))}
 "recover","credited"->{val f=json.decodeFromString(FrozenFunding.serializer(),File(path).readText());val original=requireNotNull(a.original(f.key).body()).data;check(original.same(f));check(!v.available&&v.reason=="verified_contact_required");val detail=a.detail(original.topupId).body()!!.data;check(detail.valid(owner,original.topupId)&&detail.original==original);if(phase=="recover"){check(detail.record.status=="pending"&&detail.postedCredit==null);check(a.file(f.key,f.reviewed("NATIVE-SEED-7312",mark)!!).code()==409)}else check(detail.record.status=="credited"&&detail.postedCredit?.amount==50.25&&!detail.externalSettlementVerified)}
 "other"->{val f=json.decodeFromString(FrozenFunding.serializer(),File(path).readText());check(a.original(f.key).code()==404&&a.archive("all").body()!!.data.records.isEmpty())}
 else->error("phase")
 }
 h.dispatcher.executorService.shutdown();h.connectionPool.evictAll()
}
