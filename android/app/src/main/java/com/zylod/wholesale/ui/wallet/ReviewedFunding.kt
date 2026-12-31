package com.zylod.wholesale.ui.wallet

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.math.BigDecimal
import java.util.UUID

internal fun tradeAmount(raw:String):BigDecimal?{
 val v=raw.trim().map{if(it in '০'..'৯')'0'+(it-'০') else it}.joinToString("")
 if(!Regex("[0-9]{1,12}(?:[.][0-9]{1,8})?").matches(v))return null
 return runCatching{BigDecimal(v).setScale(2,java.math.RoundingMode.UNNECESSARY)}.getOrNull()?.takeIf{it.signum()>0}
}
internal val fundingMethods=setOf("bKash","Nagad","Rocket","Upay","bank_transfer")
internal val fundingStates=listOf("all","pending","credited","failed","cancelled","rejected")
internal fun fundingMaskValid(v:String)=v=="••••"||v.startsWith("••••")&&v.length==8
internal fun fundingRef(raw:String)=raw.trim().takeIf{Regex("[A-Za-z0-9_-]{6,64}").matches(it)}
@Serializable internal data class FundingEffects(val filingOnly:Boolean,val paymentInitiated:Boolean,val providerVerified:Boolean,val walletCredited:Boolean,val beneficiaryConfirmed:Boolean,val externalFee:Double?,val externalFeeVerified:Boolean){
 fun safe()=filingOnly&&!paymentInitiated&&!providerVerified&&!walletCredited&&!beneficiaryConfirmed&&externalFee==null&&!externalFeeVerified
}
@Serializable internal data class HostedInputs(val available:Boolean,val reason:String)
@Serializable internal data class FundingView(val ownerId:String,val role:String,val available:Boolean,val reason:String?,val source:String,val currency:String,val minimum:Int,val maximum:Int,val methods:List<String>,val hostedPayment:HostedInputs,val effects:FundingEffects){
 fun valid(o:String,r:String)=ownerId==o&&role==r&&o.isNotBlank()&&source=="report_existing_transfer"&&currency=="BDT"&&minimum==10&&maximum==100000&&methods.toSet()==fundingMethods&&methods.size==fundingMethods.size&&available==(reason==null)&&!hostedPayment.available&&hostedPayment.reason=="no_reviewed_beneficiary_or_fee_quote"&&effects.safe()
}
@Serializable internal data class FrozenFunding(val ownerId:String,val key:String,val poisha:Long,val method:String,val suffix:String,val marker:String){
 fun valid()=ownerId.isNotBlank()&&key.length in 16..100&&poisha in 1000..10000000&&method in fundingMethods&&Regex("[A-Za-z0-9_-]{4}").matches(suffix)&&Regex("[a-f0-9]{64}").matches(marker)
 fun reviewed(ref:String,mark:(String,String,Boolean)->String?):JsonObject?{val raw=fundingRef(ref)?:return null;if(!valid()||mark(key,raw,false)!=marker||raw.takeLast(4)!=suffix)return null
  return buildJsonObject{put("ownerId",ownerId);put("method",method);put("amount",BigDecimal.valueOf(poisha,2).toPlainString());put("transactionReference",raw);put("confirmAlreadyTransferred",true)}}
 companion object{fun create(v:FundingView,method:String,amount:String,ref:String,mark:(String,String,Boolean)->String?):FrozenFunding?{
  val a=tradeAmount(amount)?:return null;val raw=fundingRef(ref)?:return null;if(!v.valid(v.ownerId,v.role)||!v.available||method !in v.methods||a<BigDecimal(v.minimum)||a>BigDecimal(v.maximum))return null
  val k=UUID.randomUUID().toString();return FrozenFunding(v.ownerId,k,a.movePointRight(2).longValueExact(),method,raw.takeLast(4),mark(k,raw,true)?:return null).takeIf{it.valid()}
 }}
}
@Serializable internal data class FundingOriginal(val id:String,val ownerId:String,val topupId:String,val amount:Double,val currency:String,val method:String,val reportedReferenceMasked:String,val statusAtFiling:String,val source:String,val filedAt:String,val effects:FundingEffects){
 fun valid(o:String)=id.isNotBlank()&&ownerId==o&&topupId.isNotBlank()&&walletMinor(amount) in 1000L..10000000L&&currency=="BDT"&&method in fundingMethods&&fundingMaskValid(reportedReferenceMasked)&&statusAtFiling=="pending"&&source=="owner_reported_wallet_funding"&&filedAt.isNotBlank()&&effects.safe()
 fun same(f:FrozenFunding)=valid(f.ownerId)&&walletMinor(amount)==f.poisha&&method==f.method&&reportedReferenceMasked=="••••"+f.suffix
}
@Serializable internal data class FundingRecord(val id:String,val source:String,val provider:String,val reportedReferenceMasked:String,val amount:Double,val currency:String?,val status:String,val submittedAt:String,val creditedAt:String?){
 fun valid()=id.isNotBlank()&&source in setOf("hosted_session_record","funding_record")&&provider.isNotBlank()&&fundingMaskValid(reportedReferenceMasked)&&amount.isFinite()&&status.isNotBlank()&&submittedAt.isNotBlank()&&(currency==null||Regex("[A-Z]{3}").matches(currency))
}
@Serializable internal data class FundingArchive(val ownerId:String,val status:String,val counts:Map<String,Int>,val matching:Int,val records:List<FundingRecord>,val nextCursor:String?){
 fun valid(o:String,state:String)=ownerId==o&&status==state&&state in fundingStates&&counts.values.all{it>=0}&&matching==counts[state]&&records.all{it.valid()}&&records.map{it.id}.distinct().size==records.size&&(nextCursor==null||nextCursor.isNotBlank()&&records.isNotEmpty())
}
@Serializable internal data class ActualPosting(val ledgerEntryId:String,val currency:String,val amount:Double,val postedAt:String,val source:String)
@Serializable internal data class FundingDetail(val ownerId:String,val record:FundingRecord,val original:FundingOriginal?,val postedCredit:ActualPosting?,val externalSettlementVerified:Boolean){
 fun valid(o:String,id:String)=ownerId==o&&record.id==id&&record.valid()&&!externalSettlementVerified&&(original==null||original.valid(o)&&original.topupId==id)&&(postedCredit==null||record.status=="credited"&&postedCredit.ledgerEntryId.isNotBlank()&&postedCredit.source=="matched_wallet_posting"&&postedCredit.currency==record.currency&&walletMinor(postedCredit.amount)!=null&&walletMinor(postedCredit.amount)==walletMinor(record.amount)&&postedCredit.postedAt.isNotBlank())
}
internal interface FundingApi{
 @GET("api/wallet/topup/filings")suspend fun eligibility():Response<OwnerReply<FundingView>>
 @POST("api/wallet/topup/filings")suspend fun file(@Header("Idempotency-Key")key:String,@Body body:JsonObject):Response<OwnerReply<FundingOriginal>>
 @GET("api/wallet/topup/filings")suspend fun original(@Header("Idempotency-Key")key:String):Response<OwnerReply<FundingOriginal>>
 @GET("api/wallet/topup/archive")suspend fun archive(@Query("status")state:String,@Query("cursor")cursor:String?=null,@Query("limit")limit:Int=20):Response<OwnerReply<FundingArchive>>
 @GET("api/wallet/topup/archive/{id}")suspend fun detail(@Path("id")id:String):Response<OwnerReply<FundingDetail>>
}
