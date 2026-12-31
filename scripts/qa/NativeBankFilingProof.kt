package com.zylod.wholesale.ui.finance

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.UUID

/** Isolated local native 107/108 filing and immutable read-back. */
fun main(){runBlocking{
 val base=System.getenv("QA_BASE")!!
 require(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val json=Json{ignoreUnknownKeys=true};val token=readln()
 val client=OkHttpClient.Builder().retryOnConnectionFailure(false).followRedirects(false).addInterceptor{c->c.proceed(c.request().newBuilder().header("Authorization","Bearer "+token).build())}.build()
 val http=Retrofit.Builder().client(client).baseUrl(base+"/").addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build()
 val save=http.create(BankFilingApi::class.java);val settings=http.create(BankRefApi::class.java)
 suspend fun book():List<BankRefRow>{val r=settings.book();return checkedBankRows(r.body()?.takeIf{r.isSuccessful&&it.success}?.data)?:error("book")}
 check(book().isEmpty())
 val a=BankReferenceInput("Synthetic mill bank","Synthetic buyer","QA-A-000012","North","",true);val key=UUID.randomUUID().toString()
 check(save.receipt(key).code()==404 && book().isEmpty())
 val filed=save.file(key,a);check(filed.code()==201)
 val original=filed.body()?.checked(a)?:error("invalid original receipt")
 val b=a.copy(accountNumber="QA-B-000012",isDefault=false);val other=save.file(UUID.randomUUID().toString(),b).body()?.checked(b)?:error("second reference")
 check(original.id!=other.id && book().count{it.last4=="0012"}==2)
 check(save.file(key,b).code()==409 && book().size==2)
 val next=book().single{it.id==other.id}
 check(changeBankReference(next,BankAction.Prefer,{true},{book()}){settings.prefer(next.id,BankPreferred(true))}==BankOutcome.Confirmed)
 val earlier=book().single{it.id==original.id};check(!earlier.isDefault&&original.preferredAtFiling)
 val matched=save.file(UUID.randomUUID().toString(),a);check(matched.body()?.created==false && matched.body()?.checked(a)?.id==original.id)
 check(changeBankReference(earlier,BankAction.Remove,{true},{book()}){settings.remove(earlier.id)}==BankOutcome.Confirmed)
 check(save.receipt(key).body()?.checked()==original && book().single().id==other.id)
 println("Verified with native Retrofit: two real saved references shared 0012; original opaque-key receipt survived preference change and removal without re-creating a reference, enrolling a bank or submitting a transfer.")
 client.connectionPool.evictAll();client.dispatcher.executorService.shutdown()
};kotlin.system.exitProcess(0)}
