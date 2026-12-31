package com.zylod.wholesale.ui.profile
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import java.util.UUID
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 fun api(t:String)=reviewedOwnerWire(base,t){true}.create(ReviewedIdentityApi::class.java)
 val a=api(readln());val b=api(readln());val other=api(readln());fun k()=UUID.randomUUID().toString()
 val old=a.current().body()!!.data;check(old.valid()&&old.values["businessName"]==null);val name=old.command(EditProfileFocus.GENERAL,mapOf("fullName" to "পরিবর্তিত নাম"),false)!!
 val otherField=old.command(EditProfileFocus.BUSINESS,old.draft(EditProfileFocus.BUSINESS)+("businessName" to "নাম ক"),false)!!;val key=k()
 check(a.original(key).code()==404);val result=a.edit(key,otherField);check(result.code()==201);val f=result.body()!!.data;check(f.valid(old.ownerId,otherField));check(a.edit(key,otherField).body()!!.data==f)
 check(a.edit(k(),name).code()==201);val concurrent=old.command(EditProfileFocus.BUSINESS,old.draft(EditProfileFocus.BUSINESS)+("businessType" to "wholesaler"),false)!!;check(a.edit(k(),concurrent).code()==201)
 val changed=old.command(EditProfileFocus.BUSINESS,mapOf("businessName" to "না","businessType" to "manufacturer"),false)!!;check(a.edit(k(),changed).code()==409)
 val now=a.current().body()!!.data;check(now.values==mapOf("fullName" to "পরিবর্তিত নাম","businessName" to "নাম ক","businessType" to "wholesaler"));val clear=now.command(EditProfileFocus.BUSINESS,now.draft(EditProfileFocus.BUSINESS)+("businessName" to ""),false)!!;check(a.edit(k(),clear).body()!!.data.valid(old.ownerId,clear)&&a.current().body()!!.data.values["businessName"]==null)
 check(a.original(key).body()!!.data==f&&other.original(key).code()==404&&a.edit(key,changed).code()==409)
 val seller=b.current().body()!!.data;check(seller.valid()&&seller.supplierVerificationStatus=="approved"&&seller.companyChangeRequiresReview);val draft=mapOf("companyName" to "পরিবর্তিত সরবরাহকারী");check(seller.command(EditProfileFocus.GENERAL,draft,false)==null);val c=seller.command(EditProfileFocus.GENERAL,draft,true)!!
 check(b.edit(k(),c.copy(acceptSupplierVerificationReview=false)).code()==428);val sk=k();val supplierAck=b.edit(sk,c).body()!!.data;check(supplierAck.valid(seller.ownerId,c)&&supplierAck.verificationBefore=="approved"&&supplierAck.verificationAfter=="under_review");check(b.original(sk).body()!!.data==supplierAck&&b.current().body()!!.data.values["companyName"]==draft["companyName"])
 println("Actual native 089/099: reviewed personal/business changes, independent fields preserved, stale multi-field edit refused, null clear supported, original readable after correction, supplier-specific KYC review explicitly acknowledged. No contact, bank or address writes.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
