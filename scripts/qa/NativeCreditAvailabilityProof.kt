import com.zylod.wholesale.ui.finance.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import java.io.File

fun main(args:Array<String>)=runBlocking{
 val path=args.single();val file=File(path);require(file.canonicalPath==path && Regex("/tmp/zylod-native-credit-[A-Za-z0-9_-]+/actors[.]json").matches(path))
 val json=Json{ignoreUnknownKeys=true};val tokens=json.parseToJsonElement(file.readText()).jsonObject;val clients=mutableListOf<OkHttpClient>()
 try{for(name in listOf("","buyer","other","supplier")){
    val token=tokens[name]?.jsonPrimitive?.content
    val client=OkHttpClient.Builder().followRedirects(false).addInterceptor{q->
        val req=q.request();require(req.method=="GET" && req.url.host=="127.0.0.1" && req.url.port==3389)
        q.proceed(if(token==null)req else req.newBuilder().header("Authorization","Bearer "+token).build())}.build();clients.add(client)
    val api=Retrofit.Builder().baseUrl("http://127.0.0.1:3389/").client(client).build().create(CreditStatusApi::class.java)
    val wanted=if(name.isEmpty())CreditAvailability.Login else CreditAvailability.Unavailable
    check(readCreditAvailability(api.score(),json)==wanted && readCreditAvailability(api.facility(),json)==wanted)
 };println("PASS native 119/120: guest sign-in, genuine unavailable for two buyers and supplier; old line and cash balance never became a score or spendable credit; only GET.")
 }finally{clients.forEach{it.dispatcher.executorService.shutdown();it.connectionPool.evictAll()}}
}
