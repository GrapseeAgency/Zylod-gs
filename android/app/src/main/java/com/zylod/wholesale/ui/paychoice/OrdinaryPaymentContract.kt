package com.zylod.wholesale.ui.paychoice

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

@Serializable internal data class MethodWallet(val state:String="",val currency:String?=null,val available:Double?=null)
@Serializable internal data class ReceivingRails(val bank:Boolean?=null,val bKash:Boolean?=null,val Nagad:Boolean?=null)
@Serializable internal data class Enrollment(val available:Boolean?=null,val reason:String?=null)
@Serializable internal data class ChoiceData(val ownerId:String="",val methods:List<String> = emptyList(),val wallet:MethodWallet?=null,
 val manual:ReceivingRails?=null,val codEligible:Boolean?=null,val setup:Enrollment?=null)
@Serializable internal data class ChoiceEnvelope(val success:Boolean=false,val data:ChoiceData?=null)
@Serializable internal data class MaskedReference(val id:String="",val type:String="",val lastFour:String?=null,val defaultReference:Boolean?=null,val verification:String="")
@Serializable internal data class ReferencePage(val ownerId:String="",val items:List<MaskedReference> = emptyList(),val nextCursor:String?=null,val setup:Enrollment?=null)
@Serializable internal data class ReferenceEnvelope(val success:Boolean=false,val data:ReferencePage?=null)
internal interface OrdinaryChoicesApi{
 @GET("api/orders/payment-options")suspend fun methods():Response<ChoiceEnvelope>
 @GET("api/orders/payment-options?view=saved")suspend fun saved(@Query("limit") limit:Int=24,@Query("after") cursor:String?=null):Response<ReferenceEnvelope>
}
internal val ordinaryIds=setOf("wallet","bank_transfer","mobile_banking","cod")
internal fun amountOk(x:Double?)=x!=null&&x.isFinite()&&x>=0&&runCatching{java.math.BigDecimal.valueOf(x).movePointRight(2).longValueExact()}.isSuccess
internal fun checkedOptions(owner:String,v:ChoiceData?):ChoiceData?{
 if(v==null||owner.isBlank()||v.ownerId!=owner||v.methods.size!=ordinaryIds.size||v.methods.toSet()!=ordinaryIds||v.setup?.available!=false||
  v.setup.reason!="approved_tokenized_setup_not_configured"||v.codEligible==null||v.manual?.bank==null||v.manual.bKash==null||v.manual.Nagad==null)return null
 val w=v.wallet?:return null
 if(w.state=="recorded"){if(w.currency!="BDT"||!amountOk(w.available))return null}
 else if(w.state !in setOf("not_opened","incompatible","unavailable")||w.available!=null)return null
 return v
}
internal fun checkedRefs(owner:String,cursor:String?,p:ReferencePage?):ReferencePage?{
 return p?.takeIf{it.ownerId==owner && owner.isNotBlank() && it.items.size<=24 && it.items.map{r->r.id}.distinct().size==it.items.size&&
  it.items.all{r->r.id.length in 1..128&&r.id.none{c->c.isISOControl()||c in "/?#&"}&&r.type in setOf("bKash","Nagad","Upay","Rocket","bank","credit","debit","card","other")&&
   (r.lastFour==null||r.lastFour.matches(Regex("[0-9]{4}")))&&r.defaultReference!=null&&r.verification=="not_recorded"}&&
  (it.nextCursor==null||it.items.isNotEmpty()&&it.nextCursor.length in 1..512&&it.nextCursor!=cursor)&&it.setup?.available==false&&it.setup.reason=="approved_tokenized_setup_not_configured"}
}
/** Choosing a manual brand is a UI review of configuration, not a brand-specific order/payment. */
internal enum class Choice(val wire:String){Wallet("wallet"),Bank("bank_transfer"),Bkash("mobile_banking"),Nagad("mobile_banking"),Cod("cod")}
internal data class PaymentBasis(val fingerprint:String,val payable:Double,val separateFreight:Boolean,val ownerScope:String)
internal fun eligible(choice:Choice,v:ChoiceData?,basis:PaymentBasis?):Boolean{
 if(v==null||basis==null||basis.fingerprint.isBlank()||!amountOk(basis.payable)||basis.payable<=0)return false
 return when(choice){Choice.Wallet->v.wallet?.state=="recorded"&&v.wallet.currency=="BDT"&&v.wallet.available?.let{it>=basis.payable}==true
  Choice.Bank->v.manual?.bank==true;Choice.Bkash->v.manual?.bKash==true;Choice.Nagad->v.manual?.Nagad==true;Choice.Cod->v.codEligible==true}
}
