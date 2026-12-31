package com.zylod.wholesale.ui.finance

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

/** Required issuer evidence. Missing/old projections are not usable as proof
 * that a record is masked, unverified or eligible for anything. */
@Serializable internal data class BankRefRow(val id:String,val bankName:String?,val accountNumber:String?,val last4:String?,
 val accountHolderName:String?,val branchName:String?,val routingNumber:String?,val isDefault:Boolean,val verified:Boolean,
 val verification:String,val settlementAuthorized:Boolean,val usableForCheckout:Boolean,val createdAt:String)
@Serializable internal data class BankRefBook(val success:Boolean=false,val data:List<BankRefRow>?=null)
@Serializable internal data class BankPreferred(val isDefault:Boolean)
@Serializable internal data class BankChangeAck(val success:Boolean=false)
internal interface BankRefApi{
 @GET("api/bank-accounts")suspend fun book():Response<BankRefBook>
 @DELETE("api/bank-accounts/{id}")suspend fun remove(@Path("id")id:String):Response<BankChangeAck>
 @PATCH("api/bank-accounts/{id}")suspend fun prefer(@Path("id")id:String,@Body body:BankPreferred):Response<BankChangeAck>
}
internal fun referenceSuffix(s:String?):Boolean=s==null || s.length==4 && s.none{it.isISOControl() || it in "*•"}
internal fun checkedBankRows(rows:List<BankRefRow>?):List<BankRefRow>?=rows?.takeIf { v->
 v.map{it.id}.distinct().size==v.size && v.count{it.isDefault}<=1 && v.all { r->
    r.id.isNotBlank() && r.id.length<=160 && r.id.none{it.isWhitespace()||it.isISOControl()||it in "/?#&"} &&
    !r.verified && r.verification=="not_recorded" && !r.settlementAuthorized && !r.usableForCheckout &&
    referenceSuffix(r.last4) && r.accountNumber==(r.last4?.let{"•••• "+it}) && r.createdAt.isNotBlank()
 }
}
internal enum class BankAction{Remove,Prefer}
internal enum class BankOutcome{Confirmed,Changed,Unconfirmed,ReadFailed,ScopeChanged}
/** The selected row must still be the one reviewed. Only one write; even a
 * positive acknowledgement must be corroborated by a fresh owner read. */
internal suspend fun changeBankReference(reviewed:BankRefRow,action:BankAction,current:()->Boolean,
    read:suspend()->List<BankRefRow>,write:suspend()->Unit):BankOutcome{
    if(!current())return BankOutcome.ScopeChanged
    val before=try{read()}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){return BankOutcome.ReadFailed}
    if(!current())return BankOutcome.ScopeChanged
    val original=before.singleOrNull{it.id==reviewed.id}
    if(original==null)return if(action==BankAction.Remove)BankOutcome.Confirmed else BankOutcome.Changed
    if(original!=reviewed)return BankOutcome.Changed
    if(action==BankAction.Prefer&&original.isDefault)return BankOutcome.Confirmed
    try{write()}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){/* acknowledgement unknown */}
    if(!current())return BankOutcome.ScopeChanged
    val after=try{read()}catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){return BankOutcome.Unconfirmed}
    if(!current())return BankOutcome.ScopeChanged
    val row=after.singleOrNull{it.id==reviewed.id}
    return if(action==BankAction.Remove && row==null || action==BankAction.Prefer&& row==reviewed.copy(isDefault=true) && after.count{it.isDefault}==1)BankOutcome.Confirmed
        else BankOutcome.Unconfirmed
}
