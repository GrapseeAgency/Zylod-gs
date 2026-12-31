package com.zylod.wholesale.ui.profile

import kotlinx.serialization.Serializable
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import retrofit2.Response
import retrofit2.http.GET

internal val verificationDocTypes=listOf("trade_license","tin_certificate","nid_front","bank_statement")
@Serializable internal data class ContactEvidence(val email:String,val phone:String){
 fun valid()=listOf(email,phone).all{it in setOf("verified","unverified","not_recorded")}
}
@Serializable internal data class DocumentEvidence(val type:String,val source:String,val status:String?,val recordedAt:String?,val reviewedAt:String?,val privateReferenceRecorded:Boolean,val fileReadPerformed:Boolean,val issuerVerified:Boolean){
 fun valid():Boolean{
  if(type !in verificationDocTypes||issuerVerified||fileReadPerformed)return false
  return when(source){
   "latest_record"->status in setOf("pending","under_review","verified","rejected","other_recorded")&&!recordedAt.isNullOrBlank()&&(reviewedAt==null||reviewedAt.isNotBlank())
   "not_recorded","ambiguous_latest"->status==null&&recordedAt==null&&reviewedAt==null&&!privateReferenceRecorded
   else->false
  }
 }
}
@Serializable internal data class SupplierEvidence(val supplierId:String,val status:String,val approvalRecorded:Boolean,val approvedAt:String?,val documents:List<DocumentEvidence>,val source:String,val issuerVerified:Boolean){
 fun valid()=supplierId.isNotBlank()&&source=="marketplace_supplier_review"&&!issuerVerified&&status.isNotBlank()&&approvalRecorded==(status=="approved")&&(approvalRecorded||approvedAt==null)&&documents.size==verificationDocTypes.size&&documents.map{it.type}.toSet()==verificationDocTypes.toSet()&&documents.all{it.valid()}
}
@Serializable internal data class VerificationEvidence(val ownerId:String,val role:String,val contacts:ContactEvidence,val supplierReview:SupplierEvidence?,val source:String){
 fun valid(p:OwnerProfile)=p.valid()&&ownerId==p.id&&role==p.userType&&source=="account_verification_records"&&contacts.valid()&&
   (supplierReview==null||role=="supplier"&&supplierReview.supplierId==p.supplierProfile?.id&&supplierReview.valid())
}
@Serializable internal data class VerificationEnvelope(val success:Boolean,val data:VerificationEvidence?)
internal interface VerificationReadApi{@GET("api/profile/verification")suspend fun read():Response<VerificationEnvelope>}

internal fun verificationDhakaTime(raw:String?):String?{
 if(raw==null||!Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z").matches(raw))return null
 return runCatching{val fmt=SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.ROOT).apply{isLenient=false;timeZone=TimeZone.getTimeZone("UTC")};val d=fmt.parse(raw)?:return null;SimpleDateFormat("yyyy-MM-dd HH:mm",Locale.ROOT).apply{timeZone=TimeZone.getTimeZone("Asia/Dhaka")}.format(d)}.getOrNull()
}
