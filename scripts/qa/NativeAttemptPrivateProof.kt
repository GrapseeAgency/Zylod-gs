import com.zylod.wholesale.ui.finance.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.File
import java.security.MessageDigest
import javax.imageio.ImageIO

/** Uses only the disposable private-proof fixture. No real reviewer, image, reference or transaction. */
fun main(args:Array<String>)=runBlocking{
 val dir=File(args.single());require(dir.canonicalPath==dir.path && Regex("/tmp/zylod-private-proof-[A-Za-z0-9_-]+").matches(dir.path))
 val j=Json{ignoreUnknownKeys=true};val actors=j.parseToJsonElement(File(dir,"actors.json").readText()).jsonObject
 val clients=mutableListOf<OkHttpClient>();val order="private-proof-order"
 fun api(who:String):AttemptProofApi{
    val token=actors.getValue(who).jsonPrimitive.content;val h=OkHttpClient.Builder().followRedirects(false).addInterceptor{q->
       require(q.request().url.host=="127.0.0.1" && q.request().url.port==3385 && q.request().url.encodedPath.startsWith("/api/payments/attempts/"))
       q.proceed(q.request().newBuilder().header("Authorization","Bearer "+token).build())}.build();clients.add(h)
    return Retrofit.Builder().baseUrl("http://127.0.0.1:3385/").client(h).addConverterFactory(j.asConverterFactory("application/json".toMediaType())).build().create(AttemptProofApi::class.java)
 }
 fun marker(key:String,raw:String,create:Boolean)=MessageDigest.getInstance("SHA-256").digest((key+raw).toByteArray()).joinToString(""){"%02x".format(it)}
 try{
    val a=api("owner");val b=api("other");val supplier=api("merchant");val attempt="awaiting"
    val v=a.view(attempt,order).body()!!.data;check(v.valid("owner",attempt,order)&&v.canFile&&v.proof==null)
    val bytes=File(dir,"synthetic.jpg").readBytes();require(bytes.size in 4..proofImageLimit)
    val d=ProofDraft.from(v,"native checked synthetic image",bytes,true)!!;val key=ProofKey.freeze(d,::marker)!!
    check(a.original(attempt,order,key.key).code()==404)
    // Discard the successful acknowledgement; restart with only the same persisted key and hashes.
    check(a.file(attempt,order,key.key,d.body()).code()==201)
    val s=j.encodeToString(ProofKey.serializer(),key);check(!s.contains("synthetic")&&!s.contains("FIXTURE"))
    val f=j.decodeFromString(ProofKey.serializer(),s);val resumed=api("owner")
    val original=resumed.original(attempt,order,f.key).body()!!.data;check(f.matches(original,::marker)&&original.valid(attempt,order))
    val one=resumed.view(attempt,order).body()!!.data;check(!one.canFile&&one.proof==original)
    val img=original.image!!;check(img.width==120&&img.height==90)
    val raw=resumed.image(attempt,order);check(raw.isSuccessful&&raw.headers()["Cache-Control"]?.contains("no-store")==true)
    val got=raw.body()!!.use{it.bytes()};val pixels=ImageIO.read(got.inputStream());check(pixels.width==img.width&&pixels.height==img.height&&got.size==img.size)
    check(!got.toString(Charsets.ISO_8859_1).contains("Exif\u0000"))
    check(resumed.file(attempt,order,f.key,d.body()).also{check(it.code()==200)}.body()!!.data.id==original.id)
    check(b.original(attempt,order,f.key).code()==404&&supplier.image(attempt,order).code()==404&&resumed.original("picker",order,f.key).code()==404&&resumed.original(attempt,"wrong-order",f.key).code()==404)
    val earlier=resumed.view("reported",order).body()!!.data;check(earlier.proof!=null&&earlier.status=="failed"&&!earlier.canFile)
    check(resumed.original("reported",order,"private-proof-original-key").body()!!.data==earlier.proof)
    println("PASS native 113-02: private same-attempt note/image, stripped 120×90 JPEG, lost acknowledgement and identical replay recovered one receipt; changed attempt/order and other buyer/supplier denied; older failed report retained original evidence.")
 }finally{clients.forEach{it.dispatcher.executorService.shutdown();it.connectionPool.evictAll()}}
}
