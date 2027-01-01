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

fun main(args:Array<String>)=runBlocking {
    val (base,token,role,phase,path)=args.toList()
    require(base.matches(Regex("http://127[.]0[.]0[.]1:[0-9]+")) && path.startsWith("/tmp/zylod-native-withdrawal-"))
    val json=Json { ignoreUnknownKeys=true }
    val h=OkHttpClient.Builder().retryOnConnectionFailure(false).addInterceptor { it.proceed(it.request().newBuilder().header("Authorization","Bearer "+token).build()) }.build()
    val api=Retrofit.Builder().baseUrl(base+"/").client(h).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(WithdrawalApi::class.java)
    val mark:(String,String,Boolean)->String?={k,r,_->Mac.getInstance("HmacSHA256").apply{init(SecretKeySpec(ByteArray(32){4},"HmacSHA256"))}.doFinal((k+":"+r).toByteArray()).joinToString(""){"%02x".format(it)}}
    val root=railPath(role);val owner="native-104-owner"
    val d=WithdrawalDestination.from("bank","০০০০০০১২৩৪","Synthetic holder","Synthetic bank")!!
    val ffile=File(path)
    fun saved()=json.decodeFromString(FrozenWithdrawal.serializer(),ffile.readText())
    try{
        when(phase){
            "prepare","file"->{
                val v=api.preflight(root+"/preflight").body()!!.data
                check(v.valid(owner,role) && v.buyerHeld!=null && v.supplierHeld!=null && !v.transferInitiated)
                val f=FrozenWithdrawal.freeze(v,"৫০.০১",d,mark)!!
                val serialized=json.encodeToString(FrozenWithdrawal.serializer(),f)
                check(listOf("0000001234","Synthetic bank","Synthetic holder").none{it in serialized});ffile.writeText(serialized)
                check(api.original(root+"/receipt",f.key).code()==404)
                if(phase=="file"){
                    val r=api.file(root+"/reviewed-file",f.key,f.owner,f.basis,f.reviewed(d,mark)!!)
                    check(r.code()==201) { "Expected one new filing, got "+r.code() }
                    // Simulate losing the submission response before saving any server-assigned ID.
                }
            }
            "stale"->{val f=saved();val r=api.file(root+"/reviewed-file",f.key,f.owner,f.basis,f.reviewed(d,mark)!!)
                check(r.code()==409 && r.errorBody()?.string()?.contains("withdrawal_review_changed")==true)
                check(api.original(root+"/receipt",f.key).code()==404)}
            "recover","later"->{
                val f=saved();val ack=api.original(root+"/receipt",f.key).body()!!.data;check(ack.matches(f))
                val detail=api.detail(ack.payoutId,role).body()!!.data
                check(detail.valid(role,ack.payoutId) && detail.transferEvidence==null && detail.filing.amount==ack.amount)
                if(phase=="later")check(detail.filing.status=="failed" && ack.status=="pending" && api.preflight(root+"/preflight").body()!!.data.state=="incompatible")
                else check(detail.filing.status=="pending")
                val first=api.archive(role,"all").body()!!.data
                check(first.valid(role,"all"))
                val ids=first.items.map{it.id}.toMutableSet();var cur=first.nextCursor
                while(cur!=null){val p=api.archive(role,"all",cur).body()!!.data;check(p.valid(role,"all")&&cur!=p.nextCursor);p.items.forEach{check(ids.add(it.id))};cur=p.nextCursor}
                check(ids.size==first.matching && ack.payoutId in ids && (role!="buyer"||ids.size>=24))
                check(f.reviewed(WithdrawalDestination.from("bank","9999991234","Synthetic holder","Synthetic bank")!!,mark)==null)
            }
            "other"->{val f=saved();check(api.original(root+"/receipt",f.key).code()==404)}
            "empty","foreign"->{val v=api.preflight(root+"/preflight").body()!!.data
                check(v.valid("native-104-"+phase,"buyer") && v.state==(if(phase=="empty")"not_opened" else "incompatible") && v.amount("50")==null)}
            else->error("Unexpected phase")
        }
    } finally {h.dispatcher.executorService.shutdown();h.connectionPool.evictAll()}
}
