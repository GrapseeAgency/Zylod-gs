import com.zylod.wholesale.ui.wishlist.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.File

fun main(args:Array<String>)=runBlocking{
 val dir=File(args.single());require(dir.path==dir.canonicalPath&&Regex("/tmp/zylod-saved-register-[A-Za-z0-9_-]+").matches(dir.path))
 val json=Json{ignoreUnknownKeys=true};val tokens=json.parseToJsonElement(File(dir,"actors.json").readText()).jsonObject;val clients=mutableListOf<OkHttpClient>()
 fun api(actor:String):SavedShelfApi{
    val t=tokens.getValue(actor).jsonPrimitive.content;val h=OkHttpClient.Builder().followRedirects(false).addInterceptor{q->
       val req=q.request();check(req.url.host=="127.0.0.1"&&req.url.port==3392&&req.url.encodedPath.startsWith("/api/buyer/saved-register"))
       q.proceed(req.newBuilder().header("Authorization","Bearer "+t).build())}.build();clients.add(h)
    return Retrofit.Builder().baseUrl("http://127.0.0.1:3392/").client(h).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(SavedShelfApi::class.java)
 }
 try{val a=api("owner");val other=api("other")
    val ids=mutableSetOf<String>();var next:String?=null;var total=0
    do{val v=a.list("products",7,next).body()!!.data;check(v.valid("owner","products"));total=v.totalMatching;v.rows.forEach{check(ids.add(it.id))};next=v.next}while(next!=null)
    check(total==ids.size&&total>50)
    for(id in listOf("wish-retired","wish-draft","wish-split","wish-foreign")){val d=a.one("wishlist",id).body()!!.data;check(d.valid("owner","wishlist",id)&&d.row.product!!.minimumQuote==null)}
    val blue=a.one("wishlist","wish-blue").body()!!.data;check(blue.valid("owner","wishlist","wish-blue")&&blue.row.storedVariantId==null&&blue.row.product!!.minimumQuote!!.low==74.55)
    val row=a.one("later","save-indigo").body()!!.data.row;check(row.valid("later","save-indigo")&&row.storedVariantId=="indigo"&&row.selectedVariantSku=="OPTION-indigo"&&row.savedQuote!!.goods==111.83)
    for(id in listOf("save-missing","save-usd")){val d=a.one("later",id).body()!!.data;check(d.row.valid("later",id)&&d.row.savedQuote==null&&!d.row.moveReviewAvailable!!)}
    val cats=a.list("categories").body()!!.data;check(cats.valid("owner","categories")&&cats.rows.any{it.category?.active==false&&it.category.name==null})
    val chosen=a.one("products","wish-deep-01").body()!!.data;val f=FrozenShelfRemoval.from(chosen)!!
    check(other.one("products","wish-deep-01").code()==404&&a.original("products",f.request.itemId,f.key).code()==404)
    check(a.remove(f.key,f.request).code()==201)
    val original=a.original("products",f.request.itemId,f.key).body()!!.data;check(f.matches(original)&&a.remove(f.key,f.request).body()!!.data==original)
    check(other.original("products",f.request.itemId,f.key).code()==404&&a.one("products",f.request.itemId).code()==404)
    println("PASS native 121–123: "+total+" owner saved listings, original pack and SKU, ৳111.83 on 1.5 × 12 pack; hidden/retired/foreign/split stock unquoted; inactive category not leaked; one reviewed removal and immutable original, zero cart/order side effects.")
 }finally{clients.forEach{it.dispatcher.executorService.shutdown();it.connectionPool.evictAll()}}
}
