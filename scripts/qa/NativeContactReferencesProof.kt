package com.zylod.wholesale.ui.account
import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.runBlocking
import java.util.UUID
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 val one=reviewedOwnerWire(base,readln()){true};val a=one.create(ContactRefApi::class.java);val b=reviewedOwnerWire(base,readln()){true}.create(ContactRefApi::class.java)
 val p=one.create(CurrentProfileApi::class.java).profile().body()!!.data;check(!p.phoneVerified()&&p.emailVerified())
 val before=a.read().body()!!.data;check(before.valid(p.id)&&before.effects.safe()&&before.remainingCapacity==2&&before.accounts.size==3&&before.accounts.all{!it.removable&&it.linkedAt==null})
 val key=UUID.randomUUID().toString();val handle="@test-owner";val cmd=PendingReference(key,p.id,before.basis,"add","google",digest=contactDigest(key,handle));check(a.original(key).code()==404)
 val initial=a.file(key,cmd.body(handle)!!);check(initial.code()==201);val saved=initial.body()!!.data;check(saved.valid(cmd)&&a.file(key,cmd.body(handle)!!).body()!!.data==saved)
 val v=a.read().body()!!.data;val r=v.selected(saved.entryId)!!;check(r.handle==handle&&r.linkedAt!=null&&r.provider=="google");val del=PendingReference(UUID.randomUUID().toString(),p.id,v.basis,"remove","google",saved.entryId)
 check(a.file(UUID.randomUUID().toString(),cmd.body(handle)!!).code()==409&&a.original(del.key).code()==404)
 val gone=a.file(del.key,del.body()!!);check(gone.code()==201);val ack=gone.body()!!.data;check(ack.valid(del)&&a.file(del.key,del.body()!!).body()!!.data==ack);check(a.original(key).body()!!.data==saved&&a.original(del.key).body()!!.data==ack&&b.original(del.key).code()==404)
 check(a.read().body()!!.data.accounts==before.accounts&&b.read().body()!!.data.accounts.isEmpty());val after=one.create(CurrentProfileApi::class.java).profile().body()!!.data;check(after.email==p.email&&after.emailVerified()&&!after.phoneVerified());println("PASS native 096: actual contact flags, distinct ambiguous/missing legacy IDs, staged Google handle save/remove with no OAuth identity or login side effects; original survives removal, stale review refused, separate owner's roster untouched.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
