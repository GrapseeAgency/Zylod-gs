package com.zylod.wholesale.ui.profile
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

enum class EditProfileFocus { GENERAL, BUSINESS }
private val buyerKeys=setOf("fullName","businessName","businessType")
internal val knownBusinessTypes=setOf("individual","retailer","distributor","wholesaler","manufacturer")
@Serializable internal data class IdentityFields(val ownerId:String,val role:String,val values:Map<String,String?>,val editableFields:List<String>,val businessTypeChoices:List<String>,val supplierVerificationStatus:String?,val companyChangeRequiresReview:Boolean){
 fun valid()=ownerId.isNotBlank()&&values.keys==editableFields.toSet()&&editableFields.distinct().size==editableFields.size&&when(role){
  "buyer"->editableFields.toSet()==buyerKeys&&!companyChangeRequiresReview&&supplierVerificationStatus==null&&businessTypeChoices.isNotEmpty()&&businessTypeChoices.all{it in knownBusinessTypes}
  "supplier"->editableFields==listOf("companyName")&&companyChangeRequiresReview&&businessTypeChoices.isEmpty()
  else->false
 }
 fun editable(focus:EditProfileFocus)=when{!valid()->emptyList();role=="supplier"->listOf("companyName");focus==EditProfileFocus.GENERAL->listOf("fullName");else->listOf("businessName","businessType")}
 fun draft(focus:EditProfileFocus)=editable(focus).associateWith{values[it].orEmpty()}
 fun command(focus:EditProfileFocus,raw:Map<String,String>,supplierAcknowledged:Boolean):EditIdentity?{
   val keys=editable(focus);if(keys.isEmpty()||raw.keys!=keys.toSet()||supplierAcknowledged!=companyChangeRequiresReview)return null
   val diffs=linkedMapOf<String,IdentityChange>();for(k in keys){
     val v=raw.getValue(k).trim().ifEmpty{null};if(values[k]==v)continue
     if(v==null&&k!="businessName"||v!=null&&(v.length>120||v.any{it.code<32||it.code==127})||k=="businessType"&&v !in businessTypeChoices)return null
     diffs[k]=IdentityChange(values[k],v)
   }
   return diffs.takeIf{it.isNotEmpty()}?.let{EditIdentity(ownerId,it,supplierAcknowledged)}
 }
}
@Serializable internal data class IdentityChange(val expected:String?,val value:String?)
@Serializable internal data class EditIdentity(val ownerId:String,val changes:Map<String,IdentityChange>,val acceptSupplierVerificationReview:Boolean)
@Serializable internal data class IdentityOriginal(val id:String,val ownerId:String,val role:String,val source:String,val changes:Map<String,IdentityChange>,val acceptedSupplierVerificationReview:Boolean,val verificationBefore:String?,val verificationAfter:String?,val filedAt:String){
 fun valid(owner:String,intent:EditIdentity?=null)=id.isNotBlank()&&owner==ownerId&&filedAt.isNotBlank()&&source=="owner_reviewed_profile_identity"&&changes.isNotEmpty()&&changes.values.all{it.expected!=it.value}&&when(role){"buyer"->!acceptedSupplierVerificationReview&&changes.keys.all{it in buyerKeys}&&verificationBefore==null&&verificationAfter==null;"supplier"->acceptedSupplierVerificationReview&&changes.keys==setOf("companyName");else->false}&&(intent==null||intent.ownerId==ownerId&&changes==intent.changes&&acceptedSupplierVerificationReview==intent.acceptSupplierVerificationReview)
}
internal interface ReviewedIdentityApi{
 @GET("api/profile/identity")suspend fun current():Response<OwnerReply<IdentityFields>>
 @GET("api/profile/identity")suspend fun original(@Header("Idempotency-Key")key:String):Response<OwnerReply<IdentityOriginal>>
 @PATCH("api/profile/identity")suspend fun edit(@Header("Idempotency-Key")key:String,@Body change:EditIdentity):Response<OwnerReply<IdentityOriginal>>
}
