package com.zylod.wholesale.ui.account
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import java.util.Base64
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base));val wire=reviewedOwnerWire(base,readln()){true};val api=wire.create(TaxCertificateApi::class.java);val register=wire.create(TaxRegisterApi::class.java);val buyer=reviewedOwnerWire(base,readln()){true}.create(TaxCertificateApi::class.java);val other=reviewedOwnerWire(base,readln()){true}.create(TaxCertificateApi::class.java);val bytes=Base64.getDecoder().decode(readln())
 val v=api.read().body()!!.data;check(v.valid("seller","p-seller")&&v.available&&buyer.read().body()!!.data.let{it.valid("buyer",null)&&!it.available});val before=register.read().body()!!.data;check(before.documentCount==2&&before.documents.all{it.isLatest})
 val p=CertificatePending.create(v,bytes)!!;check(v.expected==before.basis&&api.original(p.key).code()==404)
 val res=api.submit(p,bytes);check(res.code()==201);val ack=res.body()!!.data;check(ack.valid(p)&&ack.previousLatestCount==2&&ack.verificationAfter=="under_review");val now=register.read().body()!!.data;check(now.documentCount==3&&now.documents.any{it.id==ack.documentId&&it.isLatest&&it.status=="pending"}&&before.documents.all{b->now.documents.any{it.id==b.id&&it.status==b.status&&!it.isLatest}})
 check(api.submit(p,bytes).code()==409&&api.original(p.key).body()!!.data==ack&&other.original(p.key).code()==404);val old=CertificatePending.create(v,bytes)!!;check(api.submit(old,bytes).code()==409&&api.original(old.key).code()==404)
 val detail=register.detail(ack.documentId).body()!!.data;check(detail.valid(now,ack.documentId)&&!detail.effects.documentDownloadAvailable)
 println("PASS native private TIN certificate: 2 original verified metadata rows retained; 1 synthetic image filed pending and changed approved supplier to under review; one immutable key-only original after simulated interrupted response, stale refile refused, buyer and other owner segregated. No file download, issuer verification or automatic approval.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
