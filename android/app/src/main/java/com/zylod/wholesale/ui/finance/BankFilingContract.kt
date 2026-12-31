package com.zylod.wholesale.ui.finance

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
import java.time.Instant

@Serializable internal data class BankReferenceInput(val bankName:String="",val accountHolderName:String="",val accountNumber:String="",
 val branchName:String="",val routingNumber:String="",val isDefault:Boolean=false)
internal enum class BankField {Bank,Holder,Number,Branch,Routing}
internal fun BankReferenceInput.get(f:BankField)=when(f){BankField.Bank->bankName;BankField.Holder->accountHolderName;BankField.Number->accountNumber;BankField.Branch->branchName;BankField.Routing->routingNumber}
internal fun BankReferenceInput.edit(f:BankField,s:String)=when(f){BankField.Bank->copy(bankName=s);BankField.Holder->copy(accountHolderName=s);BankField.Number->copy(accountNumber=s);BankField.Branch->copy(branchName=s);BankField.Routing->copy(routingNumber=s)}
internal fun bankFieldLimit(f:BankField)=if(f==BankField.Number||f==BankField.Routing)80 else 160
internal fun invalidBankInput(v:BankReferenceInput):Set<BankField> = BankField.entries.filter{f->
 val s=v.get(f);s.any{it.code<32||it.code==127} || s.trim().length>bankFieldLimit(f) ||
 f in setOf(BankField.Bank,BankField.Holder,BankField.Number)&&s.trim().isEmpty() ||
 f==BankField.Number&&s.any{it in "*•"}
}.toSet()
internal fun normalizedBankInput(v:BankReferenceInput):BankReferenceInput?{
 if(invalidBankInput(v).isNotEmpty())return null
 return BankField.entries.fold(v){a,f->a.edit(f,a.get(f).trim())}
}
internal fun typedBankSuffix(s:String):String?=s.trim().replace(" ","").replace("-","").takeIf{it.length>4}?.takeLast(4)
@Serializable internal data class SavedBankFiling(val id:String,val bankName:String?,val accountNumber:String?,val last4:String?,
 val preferredAtFiling:Boolean,val createdAt:String,val filedAt:String,val verified:Boolean,val verification:String,val settlementAuthorized:Boolean,val usableForCheckout:Boolean)
@Serializable internal data class BankFilingEnvelope(val success:Boolean=false,val created:Boolean?=null,val data:SavedBankFiling?=null,val code:String?=null)
internal fun BankFilingEnvelope.checked(input:BankReferenceInput?=null):SavedBankFiling?{
 val r=data?:return null
 if(!success||created==null||r.id.isBlank()||r.id.any{it.isISOControl()||it in "/?#&"}||
    r.verified||r.verification!="not_recorded"||r.settlementAuthorized||r.usableForCheckout||!referenceSuffix(r.last4)||
    r.accountNumber!=r.last4?.let{"•••• "+it}||runCatching{Instant.parse(r.createdAt);Instant.parse(r.filedAt)}.isFailure)return null
 // An identical existing reference may have a different *current or prior* preference;
 // adding it is not an instruction to overwrite a later explicit preference.
 if(input!=null && (r.last4!=typedBankSuffix(input.accountNumber)||r.bankName!=input.bankName.takeUnless{it.equals("n/a",true)} ||
     created==true&&r.preferredAtFiling!=input.isDefault))return null
 return r
}
internal interface BankFilingApi{
 @POST("api/bank-accounts/file")suspend fun file(@Header("Idempotency-Key")key:String,@Body original:BankReferenceInput):Response<BankFilingEnvelope>
 @GET("api/bank-accounts/receipt")suspend fun receipt(@Header("Idempotency-Key")key:String):Response<BankFilingEnvelope>
}
