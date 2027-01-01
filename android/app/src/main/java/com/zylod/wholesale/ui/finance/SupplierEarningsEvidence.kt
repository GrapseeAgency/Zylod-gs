package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.ui.profile.OwnerReply
import com.zylod.wholesale.ui.wallet.walletMinor
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

internal val supplierPeriods=listOf("month","7d","30d","custom","all")
internal fun dhakaInput(raw:String):String? {
    val s=raw.trim().map{if(it in '০'..'৯')'0'+(it-'০') else it}.joinToString("")
    if(!Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(s))return null
    return runCatching { val parser=SimpleDateFormat("yyyy-MM-dd",Locale.US).apply { isLenient=false;timeZone=TimeZone.getTimeZone("Asia/Dhaka") };parser.parse(s)?.let(parser::format) }.getOrNull()?.takeIf{it==s}
}
internal data class EarningsWindow(val mode:String,val from:String?=null,val to:String?=null){
    fun valid()=mode in supplierPeriods && if(mode=="custom")from!=null && to!=null && dhakaInput(from)==from && dhakaInput(to)==to && from<=to else from==null&&to==null
}
@Serializable internal data class SupplierMeasure(val knownAmount:Double?,val total:Double?,val recordCount:Int,val unknownCount:Int){
    fun valid():Boolean {
        if(recordCount<0 || unknownCount !in 0..recordCount)return false
        val known=walletMinor(knownAmount)
        return (knownAmount==null || known!=null&&known>=0) && (total==null || walletMinor(total)!=null) &&
            (if(unknownCount>0 || knownAmount==null)total==null else total==knownAmount) &&
            (recordCount!=0 || known==0L && unknownCount==0)
    }
}
@Serializable internal data class EarningsDates(val mode:String,val from:String?,val to:String?,val timeZone:String){
    fun matches(q:EarningsWindow)=q.valid() && timeZone=="Asia/Dhaka" && mode==q.mode &&
        if(mode=="all")from==null && to==null else from!=null && to!=null && dhakaInput(from)==from && dhakaInput(to)==to && from<=to &&
            (mode!="custom" || q.from==from && q.to==to)
}
@Serializable internal data class CurrentSellerFunds(val basis:String,val walletState:String,val walletCurrency:String?,val buyerHoldBDT:Double?,
    val supplierHoldBDT:Double?,val spendableBDT:Double?,val supplierEscrow:SupplierMeasure){
    fun valid()=basis=="current_not_period_end" && supplierEscrow.valid() &&
        listOf(buyerHoldBDT,supplierHoldBDT,spendableBDT).all{it==null || (walletMinor(it)?:-1)>=0} && when(walletState){
        "recorded"->walletCurrency=="BDT" && spendableBDT!=null && buyerHoldBDT!=null && supplierHoldBDT!=null
        "not_opened"->walletCurrency==null && spendableBDT==null
        "incompatible"->walletCurrency!=null && walletCurrency!="BDT" && spendableBDT==null
        "unavailable"->spendableBDT==null
        else->false
    }
}
@Serializable internal data class DailyWindow(val from:String,val to:String,val timeZone:String)
@Serializable internal data class DailyBooked(val day:String,val knownAmount:Double?,val total:Double?,val recordCount:Int,val unknownCount:Int){
    fun measure()=SupplierMeasure(knownAmount,total,recordCount,unknownCount)
}
internal fun dailyMatches(w:DailyWindow,rows:List<DailyBooked>):Boolean{
    if(w.timeZone!="Asia/Dhaka" || dhakaInput(w.from)!=w.from || dhakaInput(w.to)!=w.to || rows.size !in 1..7 ||
        rows.first().day!=w.from || rows.last().day!=w.to || rows.any{!it.measure().valid() || dhakaInput(it.day)!=it.day})return false
    val fmt=SimpleDateFormat("yyyy-MM-dd",Locale.US).apply{isLenient=false;timeZone=TimeZone.getTimeZone("Asia/Dhaka")}
    return rows.zipWithNext().all{(a,b)->fmt.parse(b.day)!!.time-fmt.parse(a.day)!!.time==86400000L}
}
@Serializable internal data class SupplierEarnings(val currency:String,val period:EarningsDates,val bookedOrderCount:Int,val bookedShipmentCount:Int,
    val bookedGoodsAndFreight:SupplierMeasure,val postedWalletReleases:SupplierMeasure,val recordedExternalPayouts:SupplierMeasure,
    val netProfit:Double?,val commissionStatus:String,val platformCommission:Double?,val current:CurrentSellerFunds,val bankArrivalConfirmed:Boolean,
    val dailyBookedWindow:DailyWindow,val dailyBooked:List<DailyBooked>){
    fun valid(q:EarningsWindow)=currency=="BDT" && period.matches(q) && bookedOrderCount in 0..bookedShipmentCount &&
        bookedShipmentCount==bookedGoodsAndFreight.recordCount && bookedGoodsAndFreight.valid() && postedWalletReleases.valid() &&
        recordedExternalPayouts.valid() && netProfit==null && commissionStatus=="not_recorded" && platformCommission==null &&
        current.valid() && !bankArrivalConfirmed && dailyMatches(dailyBookedWindow,dailyBooked) &&
        (period.to==null || dailyBookedWindow.to==period.to) && (period.from==null || dailyBookedWindow.from>=period.from)
}
@Serializable internal data class SettlementRow(val id:String,val orderNumber:String,val date:String,val shipmentCount:Int,
    val grossAmount:Double,val paymentStatus:String,val fulfillmentStatuses:List<String>,val commissionAmount:Double?,val commissionStatus:String,
    val netPayout:Double?,val heldAmount:Double?,val heldEscrow:SupplierMeasure,val releasedEscrow:SupplierMeasure,
    val postedProceeds:SupplierMeasure,val bankArrivalConfirmed:Boolean,val status:String,val walletEntryId:String?){
    fun valid(order:String?=null,number:String?=null):Boolean{
        if(id.isBlank() || orderNumber.isBlank() || date.isBlank() || order!=null&&order!=id || number!=null&&number!=orderNumber ||
            shipmentCount<1 || !grossAmount.isFinite() || grossAmount<0 || paymentStatus.isBlank() || fulfillmentStatuses.isEmpty() ||
            commissionAmount!=null || commissionStatus!="not_recorded" || bankArrivalConfirmed || !heldEscrow.valid() ||
            !releasedEscrow.valid() || !postedProceeds.valid() || heldAmount!=heldEscrow.total)return false
        val a=postedProceeds.total;val e=releasedEscrow.total
        return (walletEntryId==null || walletEntryId.isNotBlank() && postedProceeds.recordCount==1 && netPayout!=null && netPayout>0) &&
            netPayout==(if(a!=null && e!=null && walletMinor(a)==walletMinor(e))a else null) && status in setOf(
            "in_escrow","evidence_incomplete","released_to_wallet","refund_status_recorded","returned_shipments","awaiting_reconciliation","awaiting_payment")
    }
}
internal val settlementEvidence=listOf("all","held_record","released_record","posted_bdt","no_record")
internal data class SettlementSelection(val evidence:String="all",val dates:EarningsWindow=EarningsWindow("all")){
    fun valid()=evidence in settlementEvidence && dates.valid()
    fun accepts(x:SettlementRow)=when(evidence){
        "all"->true; "held_record"->x.heldEscrow.recordCount>0; "released_record"->x.releasedEscrow.recordCount>0
        "posted_bdt"->(x.postedProceeds.knownAmount?:0.0)>0
        "no_record"->x.heldEscrow.recordCount==0 && x.releasedEscrow.recordCount==0 && x.postedProceeds.recordCount==0
        else->false
    }
}
@Serializable internal data class SettlementDates(val mode:String,val from:String?,val to:String?,val timeZone:String,val dateField:String){
    fun matches(s:SettlementSelection)=dateField=="latest_owned_non_cancelled_shipment" && EarningsDates(mode,from,to,timeZone).matches(s.dates)
}
@Serializable internal data class SettlementPage(val totalOrderCount:Int,val totalShipmentCount:Int,val commissionStatus:String,val totalCommissions:Double?,
    val items:List<SettlementRow>,val hasMore:Boolean,val nextCursor:String?,val totalGross:Double,val selectedEvidence:String,
    val period:SettlementDates,val commissionLifecycleAvailable:Boolean){
    fun valid(order:String?,number:String?,s:SettlementSelection=SettlementSelection())=s.valid() && period.matches(s) && selectedEvidence==s.evidence &&
        !commissionLifecycleAvailable && totalGross.isFinite() && totalGross>=0 && items.all(s::accepts) && totalOrderCount>=items.size&&totalShipmentCount>=totalOrderCount&&commissionStatus=="not_recorded"&&
        totalCommissions==null&&items.all{it.valid(order,number)}&&items.distinctBy{it.id}.size==items.size&&
        (if(order!=null||number!=null)items.size<=1 && !hasMore else true) &&
        (if(hasMore)items.isNotEmpty()&&!nextCursor.isNullOrBlank() else nextCursor==null)
}
internal interface SupplierEarningsApi{
    @GET("api/finance/earnings")suspend fun earnings(@Query("period")mode:String,@Query("from")from:String?,@Query("to")to:String?):Response<OwnerReply<SupplierEarnings>>
    @GET("api/finance/commissions")suspend fun statements(@Query("orderId")order:String?,@Query("orderNumber")number:String?,
        @Query("limit")limit:Int=20,@Query("cursor")cursor:String?=null,@Query("evidence")evidence:String="all",@Query("period")period:String="all",
        @Query("from")from:String?=null,@Query("to")to:String?=null):Response<OwnerReply<SettlementPage>>
}
