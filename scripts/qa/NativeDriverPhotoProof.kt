package com.zylod.wholesale.ui.delivery
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.Base64

fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&base.matches(Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}")))
 val tokens=List(4){readln()};val phase=readln();val originalKey=readln();val img=Base64.getDecoder().decode(readln());val r=ShipmentRoute("o","s");val clients=mutableListOf<OkHttpClient>();val json=Json{ignoreUnknownKeys=true}
 fun wire(t:String):DriverPhotoApi{val c=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).addInterceptor{x->x.proceed(x.request().newBuilder().header("Authorization","Bearer "+t).build())}.build();clients.add(c)
   return Retrofit.Builder().baseUrl(base+"/").client(c).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(DriverPhotoApi::class.java)}
 val owner=wire(tokens[0]);val driver=wire(tokens[1]);val newer=wire(tokens[2]);val other=wire(tokens[3]);val note="পরীক্ষামূলক কার্টন।"
 suspend fun file(a:DriverPhotoApi)=a.file("o","s",originalKey,"a".toRequestBody("text/plain".toMediaType()),note.toRequestBody("text/plain".toMediaType()),MultipartBody.Part.createFormData("file","prepared.jpg",img.toRequestBody("image/jpeg".toMediaType())))
 if(phase=="before"){
  val b=owner.index("o","s").body()!!.data;check(b.checked(r,"buyer")&&!b.capabilities.canUpload&&b.assets.isEmpty())
  check(file(owner).code()==403&&other.index("o","s").code()==404)
  val d=driver.index("o","s").body()!!.data;check(d.checked(r,"driver")&&d.capabilities.canUpload&&d.assignmentId=="a")
  check(driver.original("o","s",originalKey).code()==404)
  val sent=file(driver);check(sent.code()==201);val original=sent.body()!!.data;check(original.originalFor(r,"a",note)&&file(driver).body()!!.data==original)
 }else{
  check(driver.index("o","s").code()==403);check(driver.original("o","s",originalKey).body()!!.data.originalFor(r,"a",note));check(newer.index("o","s").body()!!.data.assets.isEmpty())
 }
 val b=owner.index("o","s").body()!!.data;check(b.checked(r,"buyer"));val p=b.assets.single();val token=p.grant(r,System.currentTimeMillis())!!
 val v=owner.bytes("o",p.id,"s",token);check(v.isSuccessful);val actual=p.readContent(v.body()!!)!!;check(p.width==17&&p.height==31&&!actual.contentEquals(img)&&!actual.toString(Charsets.ISO_8859_1).contains("synthetic local QA"))
 check(other.bytes("o",p.id,"s",token).code()==403);check(newer.bytes("o",p.id,"s",token).code()==403);check(owner.index("o","sibling").body()!!.data.assets.isEmpty())
 println("Native 078 "+phase+": exact private photo metadata and sanitized bytes from owner-scoped access; never signature or carrier confirmation.")
 clients.forEach{it.connectionPool.evictAll();it.dispatcher.executorService.shutdown()}
};kotlin.system.exitProcess(0)}
