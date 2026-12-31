package com.zylod.wholesale.ui.account
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

internal val rightsKinds=listOf("access","deletion","portability","rectification","restriction","objection")
internal val obligationKinds=setOf("active_listing","nonzero_wallet","pending_withdrawal","open_shipment","unreconciled_payment","held_escrow","open_return","open_dispute","open_sample")
@Serializable internal data class RightsContext(val policyRevisionId:String?,val obligationIndicators:List<String>){
 fun valid()=(policyRevisionId==null||Regex("[a-f0-9]{64}").matches(policyRevisionId))&&obligationIndicators.size==obligationIndicators.toSet().size&&obligationIndicators.all{it in obligationKinds}
}
@Serializable internal data class RightsReauth(val recent:Boolean,val validUntil:String?,val windowSeconds:Int)
@Serializable internal data class RightsCapabilities(val requestOnly:Boolean,val automaticExport:Boolean,val automaticErasure:Boolean,val accountDeactivation:Boolean,val deadlinePromised:Boolean,val obligationReviewComplete:Boolean,val indicatorScope:String,val ticketAudience:String){
 fun safe()=requestOnly&&!automaticExport&&!automaticErasure&&!accountDeactivation&&!deadlinePromised&&!obligationReviewComplete&&indicatorScope=="own_trade_and_financial_records_only"&&ticketAudience=="account_owner_and_support_admins"
}
@Serializable internal data class RightsView(val ownerId:String,val requestTypes:List<String>,val review:RightsContext,val reauthentication:RightsReauth,val capabilities:RightsCapabilities){
 fun valid(owner:String)=ownerId==owner&&ownerId.isNotBlank()&&requestTypes.toSet()==rightsKinds.toSet()&&review.valid()&&reauthentication.windowSeconds>0&&(!reauthentication.recent||!reauthentication.validUntil.isNullOrBlank())&&capabilities.safe()
}
@Serializable internal data class RightsCommand(val ownerId:String,val requestType:String,val expected:RightsContext,val acknowledgeRequestOnly:Boolean)
@Serializable internal data class PrivacyFiling(val id:String,val ownerId:String,val requestType:String,val ticketId:String?,val filedAt:String,val review:RightsContext?=null,val source:String,val exportGenerated:Boolean,val accountDeactivated:Boolean,val erasurePerformed:Boolean,val legacy:Boolean?=null,val intakeStatus:String?=null){
 fun valid(who:String,orig:RightsCommand?=null):Boolean{
  if(ownerId!=who||who.isBlank()||id.isBlank()||filedAt.isBlank()||exportGenerated||accountDeactivated||erasurePerformed)return false
  return if(source=="historical_contact_submission")legacy==true&&orig==null&&ticketId==null&&review==null&&(requestType in rightsKinds||requestType=="unspecified")
  else source=="owner_privacy_request"&&legacy!=true&&requestType in rightsKinds&&!ticketId.isNullOrBlank()&&review?.valid()==true&&(orig==null||orig==RightsCommand(who,requestType,review,true))
 }
}
@Serializable internal data class RightsArchive(val ownerId:String,val source:String,val items:List<PrivacyFiling>,val nextCursor:String?,val fulfillmentConfirmed:Boolean){
 fun valid(who:String,rail:String)=ownerId==who&&source==rail&&!fulfillmentConfirmed&&items.size<=20&&items.map{it.id}.toSet().size==items.size&&items.all{it.valid(who)&&(it.legacy==true)==(rail=="legacy")}&&(nextCursor==null||items.isNotEmpty()&&nextCursor.length in 1..1200)
}
@Serializable internal data class RightsReply<T>(val success:Boolean,val data:T)
@Serializable internal data class FrozenRights(val key:String,val cmd:RightsCommand)
@Serializable internal data class RightsTicket(val id:String,val userId:String,val status:String,val updatedAt:String?)
internal interface RightsReadApi{
 @GET("api/support/tickets/{id}?limit=1")suspend fun currentTicket(@Path("id") id:String):Response<RightsReply<RightsTicket>>
 @GET("api/legal/data-rights")suspend fun dashboard():Response<RightsReply<RightsView>>
 @GET("api/legal/data-rights")suspend fun original(@Header("Idempotency-Key") key:String):Response<RightsReply<PrivacyFiling>>
 @GET("api/legal/data-rights")suspend fun page(@Query("view") view:String="history",@Query("source") rail:String,@Query("after") after:String?=null):Response<RightsReply<RightsArchive>>
 @POST("api/legal/data-rights")suspend fun file(@Header("Idempotency-Key") key:String,@Body cmd:RightsCommand):Response<RightsReply<PrivacyFiling>>
}
