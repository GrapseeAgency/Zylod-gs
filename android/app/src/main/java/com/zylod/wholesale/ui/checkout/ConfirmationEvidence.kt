package com.zylod.wholesale.ui.checkout

import java.math.BigDecimal
import java.time.Instant
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Path

/** Scope and evidence for a post-checkout read, not instructions to pay again. */
@Serializable internal data class ConfirmationEnvelope(val success:Boolean,val data:ConfirmationOrder?=null)
@Serializable internal data class ConfirmationOrder(val id:String,val orderNumber:String,val buyerId:String,val totalAmount:Double,
    val paymentStatus:String?,val placedAt:String?,val payments:List<ConfirmationPayment>,val subOrders:List<ConfirmationShipment>)
@Serializable internal data class ConfirmationPayment(val id:String,val method:String?,val amount:Double,val status:String?,
    val transactionId:String?,val paidAt:String?,val walletDebitEvidence:ConfirmationWalletDebit?=null)
@Serializable internal data class ConfirmationWalletDebit(val source:String,val walletTransactionId:String,val orderId:String,
    val paymentId:String,val amount:Double,val currency:String,val recordedAt:String)
@Serializable internal data class ConfirmationShipment(val id:String,val orderId:String,val status:String?,val supplier:ConfirmationSeller?=null,
    val estimatedDelivery:String?=null)
@Serializable internal data class ConfirmationSeller(val companyName:String?=null)
internal interface ConfirmationApi { @GET("api/orders/{id}") suspend fun read(@Path("id") id:String):Response<ConfirmationEnvelope> }

private val identifier=Regex("[A-Za-z0-9_-]{1,128}")
internal fun confirmationId(raw:String):String?{
    val s=raw.trim().removePrefix("?");val v=when {
        s.startsWith("orderId=")->s.removePrefix("orderId=")
        s.startsWith("id=")->s.removePrefix("id=")
        else->s
    };return v.takeIf(identifier::matches)
}
internal fun ConfirmationOrder.belongs(id:String,buyer:String)=this.id==id&&buyerId==buyer&&identifier.matches(id)&&
    orderNumber.isNotBlank()&&totalAmount.isFinite()&&totalAmount>=0&&
    payments.map{it.id}.distinct().size==payments.size&&payments.all{it.id.isNotBlank()&&it.amount.isFinite()&&it.amount>=0}&&
    subOrders.map{it.id}.distinct().size==subOrders.size&&subOrders.all{it.id.isNotBlank()&&it.orderId==id}
private fun instant(s:String?)=s!=null&&runCatching{Instant.parse(s)}.isSuccess
private fun cents(n:Double):BigDecimal?=if(!n.isFinite()||n<0)null else BigDecimal.valueOf(n).stripTrailingZeros().takeIf{it.scale()<=2}
internal enum class ConfirmationMoney {COD_UNPAID,MANUAL_PENDING,PARTIAL,PAID,REFUND_RECORDED,UNPAID,UNCONFIRMED}
internal data class ConfirmationEvidence(val kind:ConfirmationMoney,val matched:List<ConfirmationPayment>)
internal fun ConfirmationOrder.evidence():ConfirmationEvidence {
    val ok=payments.filter{p->
        p.status=="success"&&instant(p.paidAt)&&cents(p.amount)?.signum()==1&&when(p.method){
            "wallet"->p.walletDebitEvidence?.let{d-> d.source=="wallet_ledger"&&d.currency=="BDT"&&d.orderId==id&&
                d.paymentId==p.id&&d.walletTransactionId.isNotBlank()&&instant(d.recordedAt)&&cents(d.amount)?.compareTo(cents(p.amount))==0 &&
                payments.count{it.walletDebitEvidence?.walletTransactionId==d.walletTransactionId}==1 }==true
            "bank_transfer","mobile_banking","cod","card"->true
            else->false
        }
    }
    val sum=ok.fold(BigDecimal.ZERO){total,p->total.add(cents(p.amount)!!)};val amount=cents(totalAmount)
    val active=payments.filter{it.status=="pending"}
    val kind=when{
        paymentStatus in setOf("refunded","partially_refunded")->ConfirmationMoney.REFUND_RECORDED
        paymentStatus=="paid"&&amount!=null&&amount.signum()>0&&sum.compareTo(amount)==0&&ok.size==payments.count{it.status=="success"}->ConfirmationMoney.PAID
        sum.signum()>0&&amount!=null&&sum<amount->ConfirmationMoney.PARTIAL
        paymentStatus=="unpaid"&&payments.none{it.status=="success"}&&active.isNotEmpty()&&active.all{it.method=="cod"&&it.transactionId.isNullOrBlank()}->ConfirmationMoney.COD_UNPAID
        paymentStatus in setOf("unpaid","pending")&&payments.none{it.status=="success"}&&active.isNotEmpty()&&active.all{it.method in setOf("bank_transfer","mobile_banking")}->ConfirmationMoney.MANUAL_PENDING
        paymentStatus=="unpaid"&&payments.none{it.status=="success"}->ConfirmationMoney.UNPAID
        else->ConfirmationMoney.UNCONFIRMED
    }
    return ConfirmationEvidence(kind,ok)
}
