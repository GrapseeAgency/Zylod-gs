package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.ui.profile.OwnerReply
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

private fun insightDay(s:String?)=s?.takeIf{dhakaInput(it)==it}?.let{SimpleDateFormat("yyyy-MM-dd",Locale.US).apply{isLenient=false;timeZone=TimeZone.getTimeZone("UTC")}.parse(it)!!.time/86400000L}
internal fun verifiedAnalysisWindow(q:EarningsWindow):Boolean=q.valid()&&(q.mode!="custom"||runCatching{(insightDay(q.to)!!-insightDay(q.from)!!) in 0L..365L}.getOrDefault(false))
@Serializable internal data class InsightWindow(val mode:String,val from:String?,val to:String?,val timeZone:String,val dateBasis:String){fun matches(q:EarningsWindow)=dateBasis=="seller_shipment_placement"&&EarningsDates(mode,from,to,timeZone).matches(q)}
@Serializable internal data class ShopOrderCohort(val placedOrders:Int,val placedShipments:Int,val nonCancelledOrders:Int,val cancelledShipments:Int,val returnedShipments:Int){
 fun valid()=placedOrders in 0..placedShipments&&nonCancelledOrders in 0..placedOrders&&cancelledShipments in 0..placedShipments&&returnedShipments in 0..(placedShipments-cancelledShipments)
}
@Serializable internal data class InsightStage(val value:Int?,val availability:String,val definition:String?=null)
@Serializable internal data class ShopFunnel(val views:InsightStage,val carts:InsightStage,val confirmedOrders:InsightStage,val currentlyConfirmedOrInFulfillment:Int,val conversionRate:Double?){
 fun valid(c:ShopOrderCohort)=listOf(views,carts).all{it.value==null&&it.availability=="not_measured"}&&conversionRate==null&&confirmedOrders.availability=="recorded"&&confirmedOrders.definition=="distinct_parent_with_owned_current_confirmed_shipment_or_explicit_confirmation_event"&&confirmedOrders.value!=null&&confirmedOrders.value in 0..c.placedOrders&&currentlyConfirmedOrInFulfillment in 0..c.placedOrders
}
@Serializable internal data class ShopTraffic(val availability:String,val sources:List<String>?,val visitors:Int?){fun valid()=availability=="not_measured"&&sources==null&&visitors==null}
@Serializable internal data class ShopCustomers(val uniqueCustomers:Int,val multipleOrdersWithinPeriod:Int,val purchasedBeforeRange:Int?,val definition:String,val personalDetailsReturned:Boolean){
 fun valid(c:ShopOrderCohort,all:Boolean)=definition=="distinct_buyers_of_non_cancelled_participating_orders"&&!personalDetailsReturned&&uniqueCustomers in 0..c.nonCancelledOrders&&multipleOrdersWithinPeriod in 0..uniqueCustomers&&(if(all)purchasedBeforeRange==null else purchasedBeforeRange!=null&&purchasedBeforeRange in 0..uniqueCustomers)
}
@Serializable internal data class BookedEvidence(val currency:String,val knownAmount:Double?,val total:Double?,val unknownCount:Int,val shipmentCount:Int,val definition:String){
 fun valid()=currency=="BDT"&&definition=="non_cancelled_booked_goods_plus_recorded_freight_not_collected_cash_or_net_profit"&&SupplierMeasure(knownAmount,total,shipmentCount,unknownCount).valid()
}
@Serializable internal data class DailyOrderCount(val day:String,val placedOrders:Int,val placedShipments:Int)
@Serializable internal data class SupplierInsights(val ownerId:String,val supplierProfileId:String,val period:InsightWindow,val orderCohort:ShopOrderCohort,val funnel:ShopFunnel,val traffic:ShopTraffic,val customers:ShopCustomers,val bookedGoodsAndFreight:BookedEvidence,val daily:List<DailyOrderCount>,val chartFrom:String?,val chartTo:String?){
 fun valid(o:String,shop:String?,q:EarningsWindow):Boolean{
    if(ownerId!=o||supplierProfileId.isBlank()||shop!=null&&shop!=supplierProfileId||!verifiedAnalysisWindow(q)||!period.matches(q)||!orderCohort.valid()||!funnel.valid(orderCohort)||!traffic.valid()||!customers.valid(orderCohort,q.mode=="all")||!bookedGoodsAndFreight.valid())return false
    if(daily.isEmpty()||daily.size>366||chartFrom!=daily.first().day||chartTo!=daily.last().day)return false
    return runCatching{daily.all{dhakaInput(it.day)==it.day&&it.placedOrders in 0..it.placedShipments&&it.placedShipments<=orderCohort.placedShipments}&&daily.zipWithNext().all{(a,b)->(insightDay(b.day)!! - insightDay(a.day)!!) == 1L}&&
        (period.from==null||daily.first().day>=period.from)&&(period.to==null||daily.last().day<=period.to)&&daily.sumOf{it.placedShipments.toLong()}<=orderCohort.placedShipments.toLong()}.getOrDefault(false)
 }
}
internal interface SupplierInsightsApi{
 @GET("api/supplier/analytics/insights")suspend fun overview(@Query("period")period:String,@Query("from")from:String?,@Query("to")to:String?):Response<OwnerReply<SupplierInsights>>
}
