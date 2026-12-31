package com.zylod.wholesale.ui.account
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import java.util.UUID
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 fun api(t:String)=reviewedOwnerWire(base,t){true}.create(DisplayPrivacyApi::class.java)
 val a=api(readln());val b=api(readln());val blank=a.read().body()!!.data;check(blank.valid("first")&&!blank.valid("second"))
 val key=UUID.randomUUID().toString();val old=blank.fields.getValue("showEmail");check(old.source=="platform_default"&&old.value==JsonPrimitive(false)&&a.original(key).code()==404)
 val c=DisplayCmd("first","showEmail",old,JsonPrimitive(true),true);val res=a.file(key,c);check(res.code()==201);val ack=res.body()!!.data;check(ack.valid(c));val v=a.read().body()!!.data;check(v.valid("first")&&v.fields.getValue("showPhone")==blank.fields.getValue("showPhone"))
 val change=DisplayCmd("first","profileVisibility",blank.fields.getValue("profileVisibility"),JsonPrimitive("private"),true);check(a.file(UUID.randomUUID().toString(),change).body()!!.data.valid(change))
 val off=c.copy(expected=v.fields.getValue("showEmail"),value=JsonPrimitive(false));check(a.file(UUID.randomUUID().toString(),off).body()!!.data.valid(off));check(a.file(UUID.randomUUID().toString(),c).code()==409)
 check(a.original(key).body()!!.data==ack&&a.file(key,c).body()!!.data==ack&&b.original(key).code()==404&&b.read().body()!!.data.fields.getValue("showEmail")==old)
 println("PASS native privacy choices: real conditional per-field settings, no automatic public contact publication or directory suppression; unrelated fields and owner untouched, original available after opt-out, stale same-value review refused.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
