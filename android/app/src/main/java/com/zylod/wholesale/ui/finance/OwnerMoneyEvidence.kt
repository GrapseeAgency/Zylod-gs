package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.ui.profile.OwnerReply
import com.zylod.wholesale.ui.wallet.walletMinor
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import retrofit2.Response
import retrofit2.http.*

@Serializable internal data class EvidencePage(val total:Int,val hasMore:Boolean,val nextCursor:String?){
    fun valid(size:Int)=total>=size && size in 0..100 && if(hasMore)size>0 && !nextCursor.isNullOrBlank() else nextCursor==null
}
@Serializable internal data class PagedEvidence<T>(val success:Boolean,val data:List<T>,val meta:EvidencePage)
@Serializable internal data class PaymentAttempt(val id:String,val orderId:String,val orderNumber:String,val amount:Double,val currency:String,
    val method:String,val status:String,val transactionId:String?,val paidAt:String?,val orderTotal:Double,val orderStatus:String,
    val receiptState:String,val submittedAt:String?,val reviewedAt:String?,val evidenceState:String,val bankDeclineReason:String?,
    val chargeInitiated:Boolean,val automaticRetryAllowed:Boolean,val providerFinalityConfirmed:Boolean){
    fun valid(idScope:String?=null,orderScope:String?=null,view:String?=null):Boolean{
        if(id.isBlank() || orderId.isBlank() || orderNumber.isBlank() || method.isBlank() || status.isBlank() || orderStatus.isBlank() ||
            idScope!=null && idScope!=id || orderScope!=null && orderScope!=orderId || view!=null && view!=status ||
            currency!="BDT" || (walletMinor(amount)?:-1)<0 || (walletMinor(orderTotal)?:-1)<0 ||
            chargeInitiated || automaticRetryAllowed || providerFinalityConfirmed || bankDeclineReason!=null ||
            receiptState!=(if(status=="success")"recorded_success" else "not_a_successful_receipt"))return false
        return when(evidenceState){
            "no_reference_recorded"->status=="pending" && transactionId.isNullOrBlank() && submittedAt==null
            "manual_report_waiting_review"->status=="pending" && !submittedAt.isNullOrBlank() && !transactionId.isNullOrBlank()
            "manual_report_rejected"->status=="failed" && !reviewedAt.isNullOrBlank() && !transactionId.isNullOrBlank()
            "manual_report_accepted"->status=="success" && !reviewedAt.isNullOrBlank() && !transactionId.isNullOrBlank()
            "gateway_failure_recorded","failure_source_unconfirmed"->status=="failed"
            "gateway_success_recorded"->status=="success"
            "status_only"->true
            else->false
        }
    }
}
@Serializable internal data class RefundAttestation(val source:String,val amount:Double,val currency:String,val method:String,
    val reference:String,val settledAt:String,val recordedAt:String)
@Serializable internal data class RefundEvidence(val id:String,val orderId:String,val orderNumber:String,val returnRequestId:String,
    val returnNumber:String,val amount:Double,val currency:String,val method:String,val reference:String,val status:String,val createdAt:String,
    val externalTransferEvidence:RefundAttestation?,val walletCreditEvidence:JsonElement?,val bankArrivalConfirmed:Boolean){
    fun valid(idScope:String?=null,orderScope:String?=null,returnScope:String?=null):Boolean {
        if(id.isBlank() || orderId.isBlank() || returnRequestId.isBlank() || orderNumber.isBlank() || returnNumber.isBlank() ||
            idScope!=null && idScope!=id || orderScope!=null && orderScope!=orderId || returnScope!=null && returnScope!=returnRequestId ||
            currency!="BDT" || (walletMinor(amount)?:-1)<0 || method.isBlank() || createdAt.isBlank() || status.isBlank() ||
            walletCreditEvidence!=null || bankArrivalConfirmed)return false
        val e=externalTransferEvidence?:return true
        return status=="processed" && e.source=="operator_attestation" && e.amount==amount && e.currency==currency &&
            e.method==method && e.reference==reference && reference.isNotBlank() && e.settledAt.isNotBlank() && e.recordedAt.isNotBlank()
    }
}
internal interface OwnerMoneyEvidenceApi{
    @GET("api/payments/attempts") suspend fun attempts(@Query("view")view:String,@Query("orderId")order:String?,
        @Query("limit")limit:Int=20,@Query("cursor")cursor:String?=null):Response<PagedEvidence<PaymentAttempt>>
    @GET("api/payments/attempts/{id}") suspend fun attempt(@Path("id")id:String,@Query("orderId")order:String?):Response<OwnerReply<PaymentAttempt>>
    @GET("api/wallet/refund") suspend fun refunds(@Query("orderId")order:String?,@Query("returnRequestId")ret:String?,
        @Query("limit")limit:Int=20,@Query("cursor")cursor:String?=null):Response<PagedEvidence<RefundEvidence>>
    @GET("api/wallet/refund/{id}") suspend fun refund(@Path("id")id:String,@Query("orderId")order:String?,
        @Query("returnRequestId")ret:String?):Response<OwnerReply<RefundEvidence>>
}

internal data class EvidenceScope(val view:String,val order:String?,val ret:String?,val selected:String?)
internal fun parseEvidenceScope(view:String,query:String):EvidenceScope?{
    if(view !in setOf("pending","failed","refund"))return null
    val raw=query.trim().removePrefix("?")
    if(raw.isBlank())return EvidenceScope(view,null,null,null)
    val id=Regex("[A-Za-z0-9_-]{1,190}")
    if(id.matches(raw))return EvidenceScope(view,raw,null,null)
    val p=mutableMapOf<String,String>()
    for(pair in raw.split("&")){
        val k=pair.substringBefore("=");val v=pair.substringAfter("=","")
        if(!id.matches(v)||k !in setOf("orderId","id","returnRequestId","attemptId","refundId","register")||p.put(k,v)!=null)return null
    }
    if("orderId" in p && "id" in p || "register" in p && p["register"]!="attempts" ||
        view!="refund" && ("refundId" in p || "returnRequestId" in p) ||
        view=="refund" && ("attemptId" in p || "register" in p))return null
    return EvidenceScope(view,p["orderId"]?:p["id"],p["returnRequestId"],p[if(view=="refund")"refundId" else "attemptId"])
}
