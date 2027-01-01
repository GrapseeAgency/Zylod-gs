package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.profile.OwnerReply
import com.zylod.wholesale.ui.account.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.*
import java.security.MessageDigest
import java.util.UUID

internal val applicationTypes=listOf("manufacturer","wholesaler","distributor","other")
internal val applicationPolicies=listOf("terms_of_service","privacy_policy","wholesale_terms")
private val applicationStates=setOf("awaiting_marketplace_review","approved","rejected")
private fun textOk(s:String,n:Int)=s.isNotBlank()&&s==s.trim()&&s.length<=n&&s.none{it.code<=31||it.code==127}
internal fun appDigest(a:ByteArray)=MessageDigest.getInstance("SHA-256").digest(a).joinToString(""){"%02x".format(it)}
@Serializable internal data class AppPolicy(val kind:String,val available:Boolean,val id:String?=null,val version:String?=null,val titleEn:String?=null,val titleBn:String?=null,val contentEn:String?=null,val contentBn:String?=null,val revisionId:String?=null){
 fun valid()=kind in applicationPolicies&&if(!available)revisionId==null else !id.isNullOrBlank()&&!version.isNullOrBlank()&&!revisionId.isNullOrBlank()&&(!contentBn.isNullOrBlank()||!contentEn.isNullOrBlank())
 fun stamp()=if(available&&valid())PolicyStamp(kind,id!!,version!!,revisionId!!)else null
}
@Serializable internal data class PolicyStamp(val kind:String,val id:String,val version:String,val revisionId:String)
@Serializable internal data class AppBank(val id:String,val bankName:String?,val last4:String?,val verified:Boolean,val settlementAuthorized:Boolean){
 fun valid()=textOk(id,190)&&!verified&&!settlementAuthorized&&(last4==null||last4.length==4&&last4.none{it.code<32})
}
@Serializable internal data class AppDoc(val id:String,val documentType:String,val byteLength:Int,val mimeType:String,val filedAt:String,val decision:String,val reviewedAt:String?,val reason:String?,val privateFileRoute:String){
 fun valid()=id.matches(Regex("[A-Za-z0-9_-]{1,190}"))&&privateFileRoute=="/api/buyer/seller-application/documents/"+id+"/file"&&documentType in sellerRequiredDocs&&byteLength in 1..taxFileMax&&mimeType in taxImageTypes&&filedAt.isNotBlank()&&decision in setOf("pending","accepted","rejected")
}
@Serializable internal data class AppRecord(val id:String,val ownerId:String,val companyName:String,val ownerName:String,val businessType:String,val district:String,val area:String,val bankReferenceId:String?,val bankReferenceSummary:AppBank?,val contactPhone:String,val state:String,val filedAt:String,val termsRevision:String,val privacyRevision:String,val wholesaleRevision:String,val uiLanguage:String,val reviewRevision:Int,val decisionAt:String?,val decisionReason:String?,val roleGranted:Boolean,val bankVerified:Boolean){
 fun valid(o:String)=ownerId==o&&textOk(id,190)&&textOk(companyName,160)&&textOk(ownerName,120)&&businessType in applicationTypes&&textOk(district,100)&&textOk(area,200)&&contactPhone.isNotBlank()&&state in applicationStates&&roleGranted==(state=="approved")&&!bankVerified&&reviewRevision>=0&&filedAt.isNotBlank()&&uiLanguage in setOf("en","bn-BD")&&
   (bankReferenceSummary==null&&bankReferenceId==null||bankReferenceSummary?.valid()==true&&bankReferenceSummary.id==bankReferenceId)&&listOf(termsRevision,privacyRevision,wholesaleRevision).all{it.isNotBlank()}
}
@Serializable internal data class AppBook(val ownerId:String,val accountRole:String,val verifiedPhone:String?,val requiredEvidence:List<String>,val businessTypes:List<String>,val privateStorageAvailable:Boolean,val maximumBytesPerImage:Int,val acceptedMimeTypes:List<String>,val marketplaceApprovalRequired:Boolean,val bankVerificationAvailable:Boolean,val policies:List<AppPolicy>,val application:AppRecord?,val documents:List<AppDoc>,val moreDocumentHistory:Boolean,val next:String?){
 fun valid(o:String,id:String?=null)=ownerId==o&&textOk(o,190)&&accountRole in setOf("buyer","supplier")&&(verifiedPhone==null||verifiedPhone.isNotBlank())&&requiredEvidence.toSet()==sellerRequiredDocs.toSet()&&businessTypes.toSet()==applicationTypes.toSet()&&
    maximumBytesPerImage==taxFileMax&&acceptedMimeTypes.toSet()==taxImageTypes&&marketplaceApprovalRequired&&!bankVerificationAvailable&&policies.map{it.kind}.sorted()==applicationPolicies.sorted()&&policies.all{it.valid()}&&
    (application==null&&accountRole=="buyer"&&documents.isEmpty()||application?.valid(o)==true&&(accountRole=="supplier")==application.roleGranted)&&documents.size<=50&&documents.all{it.valid()}&&documents.distinctBy{it.id}.size==documents.size&&
    moreDocumentHistory==(next!=null)&&(next==null||next.isNotBlank()&&documents.isNotEmpty())&&(id==null||next==null&&documents.singleOrNull()?.id==id)
 fun canReview()=valid(ownerId)&&accountRole=="buyer"&&verifiedPhone!=null&&privateStorageAvailable&&policies.all{it.available}&&(application==null||application.state=="awaiting_marketplace_review")
}
internal data class ApplicantFields(val company:String="",val name:String="",val business:String="wholesaler",val district:String="",val area:String="",val bank:String?=null){
 fun valid()=textOk(company,160)&&textOk(name,120)&&business in applicationTypes&&textOk(district,100)&&textOk(area,200)&&(bank==null||textOk(bank,190))
}
@Serializable internal data class AppIntent(val ownerId:String,val companyName:String,val ownerName:String,val businessType:String,val district:String,val area:String,val bankReferenceId:String?,val uiLanguage:String,val documentType:String,val documentMime:String,val documentBytes:Int,val documentDigest:String){
 fun valid()=textOk(ownerId,190)&&ApplicantFields(companyName,ownerName,businessType,district,area,bankReferenceId).valid()&&uiLanguage in setOf("bn-BD","en")&&documentType in sellerRequiredDocs&&documentMime in taxImageTypes&&documentBytes in 1..taxFileMax&&documentDigest.matches(Regex("[a-f0-9]{64}"))
}
internal fun appIntent(v:AppBook,fields:ApplicantFields,locale:String,docType:String,b:ByteArray):AppIntent?{if(!v.canReview()||!fields.valid()||b.size !in 1..v.maximumBytesPerImage||v.application==null&&docType!="trade_license")return null
 val mime=evidenceMime(b)?:return null;return AppIntent(v.ownerId,fields.company,fields.name,fields.business,fields.district,fields.area,fields.bank,locale,docType,mime,b.size,appDigest(b)).takeIf{it.valid()}}
@Serializable internal data class RoleAfterApproval(val accountRole:String,val publicCompanyName:String,val publicIdentityDocuments:Boolean,val publicBankDetails:Boolean)
@Serializable internal data class AppPreview(val ownerId:String,val action:String,val applicationId:String?,val reviewKey:String,val intent:AppIntent,val verifiedContact:String,val bankReference:AppBank?,val policyRevisions:List<PolicyStamp>,val afterApproval:RoleAfterApproval,val previousEvidenceRetained:Boolean,val priorAcceptedDocumentsWillReopen:Boolean,val willGrantRole:Boolean,val publiclyListed:Boolean,val settlementAuthorized:Boolean){
 fun valid(v:AppBook,w:AppIntent)=v.canReview()&&w.valid()&&ownerId==v.ownerId&&intent==w&&w.ownerId==ownerId&&action==(if(v.application==null)"open_application"else"amend_application")&&applicationId==v.application?.id&&
    reviewKey.matches(Regex("[a-f0-9]{64}"))&&verifiedContact==v.verifiedPhone&&(bankReference?.id==w.bankReferenceId)&&(bankReference==null||bankReference.valid())&&
    policyRevisions.sortedBy{it.kind}==v.policies.mapNotNull{it.stamp()}.sortedBy{it.kind}&&afterApproval.accountRole=="supplier"&&afterApproval.publicCompanyName==w.companyName&&!afterApproval.publicIdentityDocuments&&!afterApproval.publicBankDetails&&
    previousEvidenceRetained&&!willGrantRole&&!publiclyListed&&!settlementAuthorized&&(v.application!=null||!priorAcceptedDocumentsWillReopen)
}
@Serializable internal data class AppReviewBody(val intent:AppIntent,val reviewKey:String,val acceptPrivateMarketplaceReview:Boolean=true,val acceptPublishedPolicies:Boolean=true,val acceptSupplierRoleAndPublicCompanyAfterApproval:Boolean=true)
@Serializable internal data class AppFrozen(val owner:String,val previousApp:String?,val action:String,val kind:String,val size:Int,val consentRevisions:List<PolicyStamp>,val reopens:Boolean,val marker:String,val key:String){
 fun valid()=textOk(owner,190)&&action==(if(previousApp==null)"open_application"else"amend_application")&&kind in sellerRequiredDocs&&size in 1..taxFileMax&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))&&marker.matches(Regex("[a-f0-9]{64}"))&&consentRevisions.map{it.kind}.sorted()==applicationPolicies.sorted()
 companion object{fun create(v:AppBook,p:AppPreview,i:AppIntent):AppFrozen?{if(!p.valid(v,i))return null;val key=UUID.randomUUID().toString();return AppFrozen(v.ownerId,p.applicationId,p.action,i.documentType,i.documentBytes,p.policyRevisions,p.priorAcceptedDocumentsWillReopen,imageIdentity(key,p.reviewKey.toByteArray(Charsets.UTF_8)),key)}}
}
@Serializable internal data class AppOriginal(val ownerId:String,val applicationId:String,val documentId:String,val documentType:String,val byteLength:Int,val action:String,val stateAtFiling:String,val reopenedPriorAcceptedEvidence:Boolean,val consentedToSupplierRoleAndPublicCompanyAfterApproval:Boolean,val policyRevisions:List<PolicyStamp>,val filedAt:String,val roleGranted:Boolean,val bankVerified:Boolean,val settlementAuthorized:Boolean,val publiclyListed:Boolean,val previousEvidenceRetained:Boolean){
 fun matches(f:AppFrozen)=f.valid()&&ownerId==f.owner&&textOk(applicationId,190)&&(f.previousApp==null||f.previousApp==applicationId)&&textOk(documentId,190)&&documentType==f.kind&&byteLength==f.size&&action==f.action&&stateAtFiling=="awaiting_marketplace_review"&&reopenedPriorAcceptedEvidence==f.reopens&&consentedToSupplierRoleAndPublicCompanyAfterApproval&&policyRevisions.sortedBy{it.kind}==f.consentRevisions.sortedBy{it.kind}&&filedAt.isNotBlank()&&!roleGranted&&!bankVerified&&!settlementAuthorized&&!publiclyListed&&previousEvidenceRetained
}
internal interface SellerApplicantApi{
 @GET("api/buyer/seller-application")suspend fun book(@Query("limit")limit:Int?=null,@Query("after")after:String?=null,@Query("documentId")id:String?=null):Response<OwnerReply<AppBook>>
 @POST("api/buyer/seller-application/preview")suspend fun preview(@Body intent:AppIntent):Response<OwnerReply<AppPreview>>
 @Multipart @POST("api/buyer/seller-application/file")suspend fun file(@Header("Idempotency-Key")key:String,@Part("review") review:RequestBody,@Part doc:MultipartBody.Part):Response<OwnerReply<AppOriginal>>
 @GET("api/buyer/seller-application/receipt")suspend fun original(@Header("Idempotency-Key")key:String):Response<OwnerReply<AppOriginal>>
 @Streaming @GET("api/buyer/seller-application/documents/{id}/file")suspend fun privateImage(@Path("id")id:String):Response<ResponseBody>
}
internal suspend fun SellerApplicantApi.submit(f:AppFrozen,v:AppBook,p:AppPreview,i:AppIntent,bytes:ByteArray):Response<OwnerReply<AppOriginal>>{
 require(f.valid()&&p.valid(v,i)&&f.owner==v.ownerId&&f.marker==imageIdentity(f.key,p.reviewKey.toByteArray(Charsets.UTF_8))&&appDigest(bytes)==i.documentDigest&&bytes.size==i.documentBytes&&evidenceMime(bytes)==i.documentMime)
 val body=Json{encodeDefaults=true}.encodeToString(AppReviewBody.serializer(),AppReviewBody(i,p.reviewKey)).toRequestBody("application/json".toMediaType())
 return file(f.key,body,MultipartBody.Part.createFormData("file","reviewed-evidence."+i.documentMime.removePrefix("image/"),bytes.toRequestBody(i.documentMime.toMediaType())))
}
