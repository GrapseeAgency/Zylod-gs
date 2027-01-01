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
import java.util.UUID

internal val sellerRequiredDocs=listOf("trade_license","tin_certificate","nid_front","bank_statement")
internal val sellerOptionalDocs=listOf("nid_back","utility_bill")
internal val sellerDocTypes=sellerRequiredDocs+sellerOptionalDocs
private fun safeId(s:String)=s.isNotBlank()&&s.length<=190
@Serializable internal data class SellerDoc(val id:String,val documentType:String,val status:String,val uploadedAt:String,val reviewedAt:String?,val rejectionReason:String?,val byteLength:Long?,val privateFileRoute:String?,val marketplaceEvidence:Boolean,val issuerVerified:Boolean){
 fun valid(type:String?=null)=safeId(id)&&documentType.isNotBlank()&&(type==null||type==documentType)&&status.isNotBlank()&&uploadedAt.isNotBlank()&&(byteLength==null||byteLength>0)&&marketplaceEvidence&&!issuerVerified&&
   (privateFileRoute==null||id.matches(Regex("[A-Za-z0-9_-]{1,190}"))&&privateFileRoute=="/api/supplier/verification/"+id+"/file")
}
@Serializable internal data class DocBasis(val ownerId:String,val supplierProfileId:String,val documentType:String,val currentEvidence:String,val latest:SellerDoc?,val reviewKey:String,val previousStatus:String,val willReopenMarketplaceReview:Boolean,val previousEvidenceRetained:Boolean,val issuerVerified:Boolean){
 fun valid(owner:String,pid:String)=owner==ownerId&&safeId(owner)&&pid==supplierProfileId&&safeId(pid)&&documentType in sellerDocTypes&&previousStatus.isNotBlank()&&willReopenMarketplaceReview==(previousStatus=="approved")&&previousEvidenceRetained&&!issuerVerified&&reviewKey.matches(Regex("[a-f0-9]{64}"))&&
    when(currentEvidence){"not_recorded","ambiguous_latest"->latest==null;"latest_record"->latest?.valid(documentType)==true;else->false}
}
@Serializable internal data class SellerDocRegister(val ownerId:String,val supplierProfileId:String,val companyName:String,val verificationStatus:String,val approvedAt:String?,val issuedBadge:String?,val issuerVerified:Boolean,val badgeTier:String?,val expiry:String?,val requiredTypes:List<String>,val optionalTypes:List<String>,val maximumBytes:Int,val acceptedMimeTypes:List<String>,val privateStorageAvailable:Boolean,val reviews:List<DocBasis>,val totalMatching:Int,val rows:List<SellerDoc>,val next:String?){
 fun valid(o:String,type:String?,id:String?)=ownerId==o&&safeId(o)&&safeId(supplierProfileId)&&companyName.isNotBlank()&&verificationStatus.isNotBlank()&&!issuerVerified&&badgeTier==null&&expiry==null&&
   ((verificationStatus=="approved"&&issuedBadge=="marketplace_approved")||(verificationStatus!="approved"&&issuedBadge==null&&approvedAt==null))&&requiredTypes.toSet()==sellerRequiredDocs.toSet()&&optionalTypes.toSet()==sellerOptionalDocs.toSet()&&maximumBytes==taxFileMax&&acceptedMimeTypes.toSet()==taxImageTypes&&
   (type==null||type in sellerDocTypes)&&reviews.map{it.documentType}.sorted()==(type?.let(::listOf)?:sellerRequiredDocs).sorted()&&reviews.all{it.valid(o,supplierProfileId)&&it.previousStatus==verificationStatus}&&
   totalMatching>=rows.size&&rows.size<=50&&rows.all{it.valid(type)}&&rows.distinctBy{it.id}.size==rows.size&&(next==null||next.isNotBlank()&&rows.isNotEmpty())&&(id==null||next==null&&rows.singleOrNull()?.id==id)
}
@Serializable internal data class FilingDocReview(val ownerId:String,val supplierProfileId:String,val documentType:String,val reviewKey:String,val acceptPrivateMarketplaceReview:Boolean=true,val preservePreviousEvidence:Boolean=true)
@Serializable internal data class PendingSellerDoc(val key:String,val review:FilingDocReview,val before:String,val size:Int,val mime:String,val imageMarker:String){
 fun valid()=key.matches(Regex("[A-Za-z0-9_-]{16,100}"))&&safeId(review.ownerId)&&safeId(review.supplierProfileId)&&review.documentType in sellerDocTypes&&review.reviewKey.matches(Regex("[a-f0-9]{64}"))&&review.acceptPrivateMarketplaceReview&&review.preservePreviousEvidence&&before.isNotBlank()&&size in 1..taxFileMax&&mime in taxImageTypes&&imageMarker.matches(Regex("[a-f0-9]{64}"))
 fun same(bytes:ByteArray)=valid()&&bytes.size==size&&evidenceMime(bytes)==mime&&imageIdentity(key,bytes)==imageMarker
 companion object{fun from(v:SellerDocRegister,b:DocBasis,bytes:ByteArray):PendingSellerDoc?{if(!v.privateStorageAvailable||!v.valid(v.ownerId,b.documentType,null)||b!=v.reviews.singleOrNull()||bytes.size !in 1..v.maximumBytes)return null
    val mime=evidenceMime(bytes)?:return null;val key=UUID.randomUUID().toString();return PendingSellerDoc(key,FilingDocReview(v.ownerId,v.supplierProfileId,b.documentType,b.reviewKey),v.verificationStatus,bytes.size,mime,imageIdentity(key,bytes))}}
}
@Serializable internal data class SellerDocOriginal(val ownerId:String,val supplierProfileId:String,val documentId:String,val documentType:String,val statusAtFiling:String,val verificationBefore:String,val verificationAfter:String,val byteLength:Int,val mimeType:String,val filedAt:String,val previousEvidenceRetained:Boolean,val issuerVerified:Boolean,val publiclyPublished:Boolean){
 fun matches(f:PendingSellerDoc)=f.valid()&&ownerId==f.review.ownerId&&supplierProfileId==f.review.supplierProfileId&&safeId(documentId)&&documentType==f.review.documentType&&statusAtFiling=="pending"&&verificationBefore==f.before&&verificationAfter.isNotBlank()&&byteLength==f.size&&mimeType==f.mime&&filedAt.isNotBlank()&&previousEvidenceRetained&&!issuerVerified&&!publiclyPublished
}
internal interface SellerVerificationApi{
 @GET("api/supplier/verification-register")suspend fun read(@Query("type")type:String?=null,@Query("limit")limit:Int?=null,@Query("after")after:String?=null,@Query("id")id:String?=null):Response<OwnerReply<SellerDocRegister>>
 @Multipart @POST("api/supplier/verification-register/file")suspend fun file(@Header("Idempotency-Key")key:String,@Part("review") review:RequestBody,@Part doc:MultipartBody.Part):Response<OwnerReply<SellerDocOriginal>>
 @GET("api/supplier/verification-register/receipt")suspend fun original(@Header("Idempotency-Key")key:String):Response<OwnerReply<SellerDocOriginal>>
 @Streaming @GET("api/supplier/verification/{id}/file")suspend fun privateImage(@Path("id")id:String):Response<ResponseBody>
}
internal suspend fun SellerVerificationApi.submit(f:PendingSellerDoc,b:ByteArray):Response<OwnerReply<SellerDocOriginal>>{
 require(f.same(b));val review=Json{encodeDefaults=true}.encodeToString(FilingDocReview.serializer(),f.review).toRequestBody("application/json".toMediaType())
 return file(f.key,review,MultipartBody.Part.createFormData("file","private-evidence."+f.mime.removePrefix("image/"),b.toRequestBody(f.mime.toMediaType())))
}
