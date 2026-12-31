package com.zylod.wholesale.ui.account
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import java.util.UUID
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 fun c(t:String)=reviewedOwnerWire(base,t){true}.create(AppearanceApi::class.java)
 val a=c(readln());val b=c(readln());val guest=c("unrecorded-fixture");val l=AppearanceKind.LANGUAGE;val t=AppearanceKind.THEME
 check(guest.read(l.field).code()==401);val lang=a.readChoice(l,"first")!!;val theme=a.readChoice(t,"first")!!
 check(lang==AccountAppearance("bn","platform_default",0)&&theme==AccountAppearance("system","platform_default",0)&&t.deviceValue(null)=="light")
 val key=UUID.randomUUID().toString();check(a.original(l.field,key).code()==404);val body=AppearanceReview("first",lang,"en");val r=a.write(l.field,key,body);check(r.code()==201)
 val receipt=r.body()!!.data;check(receipt.valid(l,body));check(a.readChoice(t,"first")==theme);val th=AppearanceReview("first",theme,"dark");check(a.write(t.field,UUID.randomUUID().toString(),th).body()!!.data.valid(t,th))
 val back=AppearanceReview("first",a.readChoice(l,"first")!!,"bn");check(a.write(l.field,UUID.randomUUID().toString(),back).body()!!.data.valid(l,back));check(a.readChoice(l,"first")?.value==lang.value&&a.readChoice(l,"first")?.revision==2)
 check(a.write(l.field,UUID.randomUUID().toString(),body).code()==409&&a.write(l.field,key,body).body()!!.data==receipt&&a.original(l.field,key).body()!!.data==receipt&&a.original(t.field,key).code()==404&&b.original(l.field,key).code()==404)
 check(b.readChoice(l,"second")==lang&&b.readChoice(t,"second")==theme&&a.readChoice(t,"second")==null)
 println("PASS actual native owner choice: specific default despite unrelated setting row; deliberate language and theme revision/receipt; same-value ABA stale update refused; original read only under own field/account; fresh device still independently Bangla/light.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
