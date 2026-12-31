package com.zylod.wholesale.ui.delivery
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.UUID
fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val buyer=readln();val other=readln();val phase=readln();val key=readln();val date=readln();val clients=mutableListOf<OkHttpClient>();val json=Json{ignoreUnknownKeys=true}
 fun wire(t:String):DatePreferenceApi{val c=OkHttpClient.Builder().retryOnConnectionFailure(false).followRedirects(false).addInterceptor{x->x.proceed(x.request().newBuilder().header("Authorization","Bearer "+t).build())}.build();clients.add(c)
 return Retrofit.Builder().baseUrl(base+"/").client(c).addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(DatePreferenceApi::class.java)}
 val a=wire(buyer);val foreign=wire(other);val terms=DateTerms(date,"morning","ক্রেতার মূল পরীক্ষামূলক নোট।");check(foreign.list("o").code()==404)
 if(phase=="before"){
  check(a.original("o",key).code()==404);val v=a.file("o",key,terms);check(v.code()==201);val d=v.body()!!.data;check(d.matches("o",terms)&&d.noticeCount==1)
  check(a.original("o",key).body()!!.data==d&&a.file("o",key,terms).body()!!.data==d)
  val fresh=UUID.randomUUID().toString();check(a.file("o",fresh,terms).code()==409&&a.original("o",fresh).code()==404)
  check(a.file("o",key,terms.copy(window="afternoon")).code()==409)
 }else if(phase=="history"){
  var cursor:String?=null;val ids=mutableSetOf<String>();var count=0
  do{val p=a.list("o",cursor,9).body()!!;check(p.valid(cursor,ids)&&p.hasMore!=null&&p.data.size<=9);check(p.data.none{it.instructions=="FOREIGN SYNTHETIC NOTE"});ids+=p.data.map{it.id};count++;cursor=p.nextCursor}while(cursor!=null)
  check(ids.size==56&&count==7);val c=a.list("o",null,9).body()!!.nextCursor!!;check(a.list("previous",c,9).code()==400&&foreign.list("o",c,9).code()==404)
 }else{
  val d=a.original("o",key).body()!!.data;check(d.matches("o",terms))
  val recent=a.list("o").body()!!.data;val old=recent.single{it.id==d.id};check(old.status=="superseded"&&old.instructions=="Later synthetic correction"&&old.originalDay()==date)
  check(recent.any{it.id!=d.id&&it.instructions=="A later synthetic request"});check(a.original("previous",key).code()==404)
 }
 println("Native order-wide preference "+phase+": original buyer terms anchored separately from current history and carrier appointments.")
 clients.forEach{it.connectionPool.evictAll();it.dispatcher.executorService.shutdown()}
};kotlin.system.exitProcess(0)}
