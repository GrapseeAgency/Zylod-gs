package com.zylod.wholesale.ui.wallet

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import java.math.BigDecimal

// All comparisons are in integer minor units; reported holdings and escrow never create wallet funds.
internal fun walletMinor(value:Double?):Long?=value?.takeIf(Double::isFinite)?.let{runCatching{BigDecimal.valueOf(it).movePointRight(2).longValueExact()}.getOrNull()}?.takeIf{it in -9007199254740991L..9007199254740991L}
@Serializable internal data class PostedMeasure(val currency:String,val knownAmount:Double,val knownCount:Int,val unknownCount:Int,val total:Double?){
 fun valid():Boolean{val k=walletMinor(knownAmount)?:return false;return currency=="BDT"&&k>=0&&knownCount>=0&&unknownCount>=0&&(knownCount>0||k==0L)&&if(unknownCount==0)walletMinor(total)==k else total==null}
}
@Serializable internal data class PostedSides(val scope:String,val credits:PostedMeasure?,val debits:PostedMeasure?)
@Serializable internal data class EscrowSide(val held:PostedMeasure,val released:PostedMeasure,val otherCount:Int){fun valid()=held.valid()&&released.valid()&&otherCount>=0}
@Serializable internal data class SeparateEscrow(val buyer:EscrowSide,val supplier:EscrowSide,val separateFromWallet:Boolean)
@Serializable internal data class PostedRow(val id:String,val type:String,val amount:Double,val balanceAfter:Double,val currency:String?,val direction:String,val description:String?,val date:String){
 fun valid()=id.isNotBlank()&&type.isNotBlank()&&date.isNotBlank()&&amount.isFinite()&&balanceAfter.isFinite()&&direction==when{amount>0->"credit";amount<0->"debit";else->"zero"}&&(currency==null||currency.matches(Regex("[A-Z]{3}")))
}
@Serializable internal data class OwnerWallet(val ownerId:String,val role:String,val id:String?,val walletId:String?,val walletState:String,val withdrawalState:String,val currency:String?,val recordedBalance:Double?,val ledgerBalance:Double?,val availableBalance:Double?,val buyerHeld:Double?,val supplierHeld:Double?,val reservedForWithdrawal:Double?,val holdCurrency:String,val ledger:PostedSides,val escrow:SeparateEscrow,val totalRefunds:Double?,val summaryCurrency:String,val recentTransactions:List<PostedRow>){
 fun validFor(owner:String,accountRole:String):Boolean{
  if(ownerId!=owner||owner.isBlank()||role!=accountRole||id!=walletId||walletState!=withdrawalState||walletState !in setOf("not_opened","recorded","incompatible","unavailable")||holdCurrency!="BDT"||summaryCurrency!="BDT")return false
  if(currency!=null&&!currency.matches(Regex("[A-Z]{3}"))||recordedBalance!=ledgerBalance||recordedBalance!=null&&walletMinor(recordedBalance)==null||totalRefunds!=null&&(walletMinor(totalRefunds)?:-1L)<0)return false
  if(ledger.scope!="posted_wallet_records"||!escrow.separateFromWallet||!escrow.buyer.valid()||!escrow.supplier.valid()||recentTransactions.size>5||recentTransactions.any{!it.valid()}||recentTransactions.map{it.id}.distinct().size!=recentTransactions.size)return false
  if(walletState=="not_opened"){if(id!=null||currency!=null||recordedBalance!=null||recentTransactions.isNotEmpty()||ledger.credits!=null||ledger.debits!=null)return false}
  else if(id.isNullOrBlank()||ledger.credits?.valid()!=true||ledger.debits?.valid()!=true)return false
  if(listOf(buyerHeld,supplierHeld,reservedForWithdrawal,availableBalance).any{it!=null&&(walletMinor(it)?:-1L)<0})return false
  val bh=walletMinor(buyerHeld);val sh=walletMinor(supplierHeld);val rh=walletMinor(reservedForWithdrawal)
  if(rh!=null&&(bh==null||sh==null||rh!=bh+sh))return false
  val gross=walletMinor(recordedBalance);return if(walletState=="recorded")currency=="BDT"&&gross!=null&&gross>=0&&rh!=null&&walletMinor(availableBalance)==(gross-rh).coerceAtLeast(0L)
    else availableBalance==null&&(walletState!="incompatible"||currency!="BDT")
 }
}
internal interface OwnerWalletApi{
 @GET("api/wallet")suspend fun wallet():Response<OwnerReply<OwnerWallet>>
 @GET("api/wallet/balance")suspend fun breakdown():Response<OwnerReply<OwnerWallet>>
}
