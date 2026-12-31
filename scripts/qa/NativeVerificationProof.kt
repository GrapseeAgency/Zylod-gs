package com.zylod.wholesale.ui.profile
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 suspend fun records(token:String):Pair<OwnerProfile,VerificationEvidence>{val a=reviewedOwnerWire(base,token){true};val p=a.create(CurrentProfileApi::class.java).profile().body()!!.data;val r=a.create(VerificationReadApi::class.java).read();val data=r.body()!!.data!!;check(r.isSuccessful&&data.valid(p));return p to data}
 val (pb,b)=records(readln());val (ps,s)=records(readln());val (_,none)=records(readln());check(pb.id=="qa-buyer"&&b.supplierReview==null&&b.contacts.email=="verified"&&b.contacts.phone=="not_recorded")
 val sup=s.supplierReview!!;check(ps.id=="qa-seller"&&!b.valid(ps)&&!s.valid(pb)&&sup.approvalRecorded&&sup.documents.size==4)
 val docs=sup.documents.associateBy{it.type};check(docs.getValue("trade_license").let{it.source=="ambiguous_latest"&&it.status==null&&!it.privateReferenceRecorded});check(docs.getValue("tin_certificate").let{it.source=="latest_record"&&it.status=="under_review"&&it.privateReferenceRecorded&&!it.fileReadPerformed&&!it.issuerVerified});check(docs.getValue("nid_front").source=="not_recorded");check(none.contacts.email=="not_recorded"&&none.supplierReview==null)
 check(reviewedOwnerWire(base,"missing-fixture"){true}.create(VerificationReadApi::class.java).read().code()==401)
 println("PASS real native verification evidence: buyer, approved marketplace supplier, missing contact despite a legacy verified flag; same-time documents were not chosen arbitrarily, private reference only, no file opened or issuer approval inferred.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
