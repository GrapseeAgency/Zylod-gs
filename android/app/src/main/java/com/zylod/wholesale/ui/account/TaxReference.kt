package com.zylod.wholesale.ui.account

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
import javax.crypto.Mac
import javax.crypto.SecretKey
import java.nio.charset.StandardCharsets

internal fun normalizeTin(raw:String):String?=raw.trim().map{when(it){in '০'..'৯'->'0'+(it-'০');in '0'..'9'->it;else->return null}}.joinToString("").takeIf{it.length==12}
internal fun safeTaxMask(v:String?)=v==null||Regex("••••(?:[A-Za-z0-9০-৯]{4})?").matches(v)
internal fun taxIntentMarker(key:SecretKey,id:String,raw:String):String?{val tin=normalizeTin(raw)?:return null;val mac=Mac.getInstance("HmacSHA256");mac.init(key);return mac.doFinal((id+":"+tin).toByteArray(StandardCharsets.UTF_8)).joinToString(""){"%02x".format(it)}}
@Serializable internal data class TaxScope(val ownerReportedOnly:Boolean,val issuerVerified:Boolean,val vatBinSupported:Boolean,val filingVerified:Boolean,val exemptionVerified:Boolean,val documentDownloadAvailable:Boolean){
 fun safe()=ownerReportedOnly&&!issuerVerified&&!vatBinSupported&&!filingVerified&&!exemptionVerified&&!documentDownloadAvailable
}
@Serializable internal data class TaxBasis(val revision:Int,val masked:String?,val verificationStatus:String,val reviewSnapshot:String){
 fun valid()=revision in 0 until Int.MAX_VALUE&&safeTaxMask(masked)&&verificationStatus.isNotBlank()&&Regex("[a-f0-9]{64}").matches(reviewSnapshot)
}
@Serializable internal data class TaxDoc(val id:String,val type:String,val status:String,val uploadedAt:String,val reviewedAt:String?,val isLatest:Boolean){
 fun valid()=id.isNotBlank()&&id.length<=180&&type=="tin_certificate"&&status.isNotBlank()&&uploadedAt.isNotBlank()&&(reviewedAt==null||reviewedAt.isNotBlank())
}
private fun validDocPage(rows:List<TaxDoc>,count:Int,cursor:String?)=count>=rows.size&&rows.size<=50&&rows.all{it.valid()}&&rows.map{it.id}.distinct().size==rows.size&&(cursor==null||Regex("[A-Za-z0-9_-]{1,800}").matches(cursor))
@Serializable internal data class TaxCatalog(val ownerId:String,val role:String,val supplierProfileId:String?,val maskedTaxId:String?,val recorded:Boolean,val canAmend:Boolean,val format:String?,val basis:TaxBasis?,val documents:List<TaxDoc>,val documentCount:Int,val nextCursor:String?,val effects:TaxScope){
 fun valid(who:String,expectedRole:String,pid:String?)=ownerId==who&&who.isNotBlank()&&role==expectedRole&&role in setOf("buyer","supplier")&&supplierProfileId==pid&&safeTaxMask(maskedTaxId)&&recorded==(maskedTaxId!=null)&&effects.safe()&&validDocPage(documents,documentCount,nextCursor)&&
  if(role=="supplier"&&pid!=null)canAmend&&format=="bd_tin_12_digits"&&basis?.valid()==true&&basis.masked==maskedTaxId else !canAmend&&pid==null&&format==null&&basis==null&&!recorded&&documentCount==0
}
@Serializable internal data class TaxDocs(val ownerId:String,val role:String,val supplierProfileId:String?,val documents:List<TaxDoc>,val documentCount:Int,val nextCursor:String?,val effects:TaxScope){
 fun valid(v:TaxCatalog)=ownerId==v.ownerId&&role==v.role&&supplierProfileId==v.supplierProfileId&&effects.safe()&&validDocPage(documents,documentCount,nextCursor)
}
@Serializable internal data class TaxDetail(val ownerId:String,val supplierProfileId:String,val document:TaxDoc,val effects:TaxScope){
 fun valid(v:TaxCatalog,id:String)=ownerId==v.ownerId&&supplierProfileId==v.supplierProfileId&&document.id==id&&document.valid()&&effects.safe()
}
@Serializable internal data class TaxAmendment(val ownerId:String,val supplierProfileId:String,val expected:TaxBasis,val taxId:String,val acceptVerificationReview:Boolean=true)
@Serializable internal data class TaxPending(val key:String,val ownerId:String,val supplierProfileId:String,val expected:TaxBasis,val proposedMask:String,val deviceMac:String){
 fun valid()=key.length in 16..100&&ownerId.isNotBlank()&&supplierProfileId.isNotBlank()&&expected.valid()&&Regex("••••[0-9]{4}").matches(proposedMask)&&Regex("[a-f0-9]{64}").matches(deviceMac)
 fun exact(raw:String,mac:String?):TaxAmendment?{val canonical=normalizeTin(raw)?:return null;if(!valid()||mac!=deviceMac||"••••"+canonical.takeLast(4)!=proposedMask)return null;return TaxAmendment(ownerId,supplierProfileId,expected,canonical)}
}
@Serializable internal data class TaxPublicRevision(val revision:Int,val masked:String?)
@Serializable internal data class TaxFiling(val id:String,val ownerId:String,val supplierProfileId:String,val source:String,val previous:TaxPublicRevision,val result:TaxPublicRevision,val verificationBefore:String,val verificationAfter:String,val documentsRequiringReview:Int,val filedAt:String,val effects:TaxScope){
 fun valid(p:TaxPending)=p.valid()&&id.isNotBlank()&&ownerId==p.ownerId&&supplierProfileId==p.supplierProfileId&&source=="owner_reported_tax_reference_change"&&previous==TaxPublicRevision(p.expected.revision,p.expected.masked)&&result.revision==previous.revision+1&&result.masked==p.proposedMask&&verificationBefore==p.expected.verificationStatus&&verificationAfter.isNotBlank()&&documentsRequiringReview>=0&&filedAt.isNotBlank()&&effects.safe()
}
internal interface TaxRegisterApi{
 @GET("api/profile/tax")suspend fun read():Response<RightsReply<TaxCatalog>>
 @GET("api/profile/tax/documents")suspend fun docs(@Query("cursor") key:String):Response<RightsReply<TaxDocs>>
 @GET("api/profile/tax/documents/{id}")suspend fun detail(@Path("id") id:String):Response<RightsReply<TaxDetail>>
 @PATCH("api/profile/tax")suspend fun amend(@Header("Idempotency-Key") key:String,@Body c:TaxAmendment):Response<RightsReply<TaxFiling>>
 @GET("api/profile/tax")suspend fun original(@Header("Idempotency-Key") key:String):Response<RightsReply<TaxFiling>>
}
