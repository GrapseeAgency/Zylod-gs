package com.zylod.wholesale.ui.account
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Response
import retrofit2.http.*
import java.io.InputStream
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.util.UUID
@Serializable internal data class CertificateScope(val privateMarketplaceEvidence:Boolean,val previousEvidencePreserved:Boolean,val issuerVerified:Boolean,val automaticApproval:Boolean,val documentDownloadAvailable:Boolean){
 fun safe()=privateMarketplaceEvidence&&previousEvidencePreserved&&!issuerVerified&&!automaticApproval&&!documentDownloadAvailable
}
@Serializable internal data class CertificateView(val ownerId:String,val supplierProfileId:String?,val available:Boolean,val source:String,val expected:TaxBasis?,val acceptedMimeTypes:List<String>,val maxBytes:Int,val effects:CertificateScope){
 fun valid(owner:String,pid:String?)=ownerId==owner&&owner.isNotBlank()&&supplierProfileId==pid&&source=="tax_certificate_submission"&&acceptedMimeTypes.toSet()==taxImageTypes&&maxBytes==taxFileMax&&effects.safe()&&(pid!=null&&expected?.valid()==true||pid==null&&!available&&expected==null)
}
@Serializable internal data class CertificateReview(val ownerId:String,val supplierProfileId:String,val expected:TaxBasis,val documentType:String="tin_certificate",val acceptPrivateMarketplaceReview:Boolean=true,val preservePreviousEvidence:Boolean=true)
@Serializable internal data class CertificatePending(val key:String,val review:CertificateReview,val mime:String,val size:Int,val contentMarker:String){
 fun valid()=key.length in 16..100&&review.ownerId.isNotBlank()&&review.supplierProfileId.isNotBlank()&&review.expected.valid()&&review.documentType=="tin_certificate"&&review.acceptPrivateMarketplaceReview&&review.preservePreviousEvidence&&mime in taxImageTypes&&size in 1..taxFileMax&&Regex("[a-f0-9]{64}").matches(contentMarker)
 fun exact(a:ByteArray)=valid()&&a.size==size&&evidenceMime(a)==mime&&imageIdentity(key,a)==contentMarker
 companion object{fun create(v:CertificateView,a:ByteArray):CertificatePending?{val p=v.supplierProfileId?:return null;val b=v.expected?:return null;val m=evidenceMime(a)?:return null;if(!v.available||!v.valid(v.ownerId,p)||a.size !in 1..v.maxBytes)return null;val k=UUID.randomUUID().toString();return CertificatePending(k,CertificateReview(v.ownerId,p,b),m,a.size,imageIdentity(k,a))}}
}
@Serializable internal data class CertificateOriginal(val id:String,val ownerId:String,val supplierProfileId:String,val documentId:String,val documentType:String,val statusAtFiling:String,val source:String,val previousLatestCount:Int,val referenceRevision:Int,val verificationBefore:String,val verificationAfter:String,val mimeType:String,val byteLength:Int,val filedAt:String,val effects:CertificateScope){
 fun valid(f:CertificatePending)=f.valid()&&id.isNotBlank()&&ownerId==f.review.ownerId&&supplierProfileId==f.review.supplierProfileId&&documentId.isNotBlank()&&documentType=="tin_certificate"&&statusAtFiling=="pending"&&source=="owner_private_tax_certificate_filing"&&previousLatestCount>=0&&referenceRevision==f.review.expected.revision&&verificationBefore==f.review.expected.verificationStatus&&verificationAfter.isNotBlank()&&mimeType==f.mime&&byteLength==f.size&&filedAt.isNotBlank()&&effects.safe()
}
internal interface TaxCertificateApi{
 @GET("api/profile/tax/documents/filings")suspend fun read():Response<RightsReply<CertificateView>>
 @Multipart @POST("api/profile/tax/documents/filings")suspend fun send(@Header("Idempotency-Key") key:String,@Part("review") terms:RequestBody,@Part file:MultipartBody.Part):Response<RightsReply<CertificateOriginal>>
 @GET("api/profile/tax/documents/filings")suspend fun original(@Header("Idempotency-Key") key:String):Response<RightsReply<CertificateOriginal>>
}
internal suspend fun TaxCertificateApi.submit(f:CertificatePending,a:ByteArray):Response<RightsReply<CertificateOriginal>>{
 require(f.exact(a));val json=Json{encodeDefaults=true};val terms=json.encodeToString(CertificateReview.serializer(),f.review).toRequestBody("application/json".toMediaType())
 return send(f.key,terms,MultipartBody.Part.createFormData("file","certificate."+f.mime.removePrefix("image/"),a.toRequestBody(f.mime.toMediaType())))
}
