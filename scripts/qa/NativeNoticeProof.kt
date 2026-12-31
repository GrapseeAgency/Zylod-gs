package com.zylod.wholesale.ui.account
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*
import java.util.UUID
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 fun client(token:String)=reviewedOwnerWire(base,token){true}.create(NoticeApi::class.java)
 val a=client(readln());val b=client(readln());val guest=client("missing-fixture")
 suspend fun read(x:NoticeApi,owner:String)=x.read().body()!!.data!!.also{check(it.valid(owner))}
 fun command(v:NoticeView,k:String,value:JsonElement)=noticeCommand(v.ownerId,mapOf(k to NoticeChange(v.fields.getValue(k),value)))!!
 val orig=read(a,"first");val other=read(b,"second");val key=UUID.randomUUID().toString()
 check(!orig.accountRecordExists&&!other.accountRecordExists&&guest.read().code()==401&&a.original(key).code()==404)
 val c=command(orig,"pushPromotions",JsonPrimitive(true));val ack=a.file(key,c);check(ack.code()==201);val receipt=ack.body()!!.data!!;check(receipt.valid("first",c))
 val q=command(orig,"quietHours",quietValue(true,"২২:৩০","০৬:১৫","Asia/Dhaka"));check(a.file(UUID.randomUUID().toString(),q).body()?.data?.valid("first",q)==true)
 val stale=command(orig,"pushPromotions",JsonPrimitive(false));check(a.file(UUID.randomUUID().toString(),stale).code()==409&&a.file(key,stale).code()==409)
 val live=read(a,"first");check(live.fields.getValue("emailPromotions").value==JsonPrimitive(false)&&live.fields.getValue("inAppPromotions").source=="platform_default")
 val off=command(live,"pushPromotions",JsonPrimitive(false));check(a.file(UUID.randomUUID().toString(),off).body()?.data?.valid("first",off)==true)
 check(a.original(key).body()!!.data==receipt&&b.original(key).code()==404&&read(b,"second")==other&&read(a,"first").fields.getValue("pushPromotions").value==JsonPrimitive(false))
 println("PASS independent native Retrofit: read-only default, real Bangla quiet-hours, explicit separate push opt-in/out, stale edit refused, immutable original after later change, other owner isolated.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
