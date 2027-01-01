package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

private fun consoleId(s:String)=s.isNotBlank()&&s.length<=190
@Serializable internal data class ConsoleStore(val id:String,val companyName:String,val verificationStatus:String,val verifiedAt:String?,val rating:Double?,val ratingCount:Int){
 fun valid()=consoleId(id)&&companyName.isNotBlank()&&verificationStatus=="approved"&&ratingCount>=0&&(if(ratingCount==0)rating==null else rating!=null&&rating.isFinite()&&rating in 0.0..5.0)
}
@Serializable internal data class ConsoleDay(val day:String,val bookedGoodsAndFreight:DailyBooked,val bookedParentOrders:Int,val bookedShipments:Int,val scope:String)
@Serializable internal data class ConsoleChart(val source:String,val window:DailyWindow,val rows:List<DailyBooked>)
@Serializable internal data class ConsoleStock(val ownListingCount:Int,val publishedListingCount:Int,val stockAlertListingCount:Int)
@Serializable internal data class ConsoleNoticesCount(val total:Int,val unread:Int)
@Serializable internal data class ConsoleSettlement(val weekPostedWalletReleases:SupplierMeasure,val weekOperatorAttestedPayouts:SupplierMeasure,val bankArrivalConfirmed:Boolean)
@Serializable internal data class ConsoleSnapshot(val source:String,val eventStreamConfirmed:Boolean)
@Serializable internal data class VerifiedConsole(val ownerId:String,val supplier:ConsoleStore,val scope:String,val asOf:String,val timeZone:String,val readOnly:Boolean,val source:String,
 val today:ConsoleDay,val chart:ConsoleChart,val inventory:ConsoleStock,val pendingShipments:Int,val unansweredPublishedQuestions:Int,val openCustomerInquiries:Int,val shipmentNotices:ConsoleNoticesCount,val settlement:ConsoleSettlement,val live:ConsoleSnapshot){
 fun valid(owner:String)=ownerId==owner&&consoleId(owner)&&supplier.valid()&&scope=="overview"&&timeZone=="Asia/Dhaka"&&readOnly&&asOf.isNotBlank()&&source=="verified_supplier_profile_records"&&
    today.scope=="non_cancelled_own_shipments_placed_on_dhaka_date"&&today.bookedParentOrders in 0..today.bookedShipments&&today.day==chart.window.to&&
    chart.source=="booked_goods_and_freight_not_cash"&&dailyMatches(chart.window,chart.rows)&&chart.rows.last()==today.bookedGoodsAndFreight&&
    inventory.publishedListingCount in 0..inventory.ownListingCount&&inventory.stockAlertListingCount in 0..inventory.ownListingCount&&
    listOf(pendingShipments,unansweredPublishedQuestions,openCustomerInquiries).all{it>=0}&&shipmentNotices.unread in 0..shipmentNotices.total&&
    !settlement.bankArrivalConfirmed&&settlement.weekPostedWalletReleases.valid()&&settlement.weekOperatorAttestedPayouts.valid()&&!live.eventStreamConfirmed&&live.source=="read_snapshot"
}
@Serializable internal data class ConsoleRow(val id:String,val name:String?=null,val sku:String?=null,val stockQuantity:Double?=null,val unit:String?=null,val bundleSize:Double?=null,val purchaseUnit:String?=null,val threshold:Double?=null,val thresholdSource:String?=null,val severity:String?=null,val published:Boolean?=null,
 val title:String?=null,val body:String?=null,val type:String?=null,val createdAt:String?=null,val isRead:Boolean?=null,val orderNumber:String?=null,val shipmentId:String?=null,val orderId:String?=null){
 fun valid(view:String)=consoleId(id)&&when(view){
  "alerts"->!name.isNullOrBlank()&&stockQuantity!=null&&stockQuantity.isFinite()&&threshold!=null&&threshold.isFinite()&&stockQuantity<=threshold&&!unit.isNullOrBlank()&&thresholdSource in setOf("listing","platform_fallback")&&severity==(if(stockQuantity<=0)"out" else "low")&&published!=null&&orderId==null&&shipmentId==null
  "notices"->!title.isNullOrBlank()&&body!=null&&!type.isNullOrBlank()&&!createdAt.isNullOrBlank()&&isRead!=null&&!orderNumber.isNullOrBlank()&&consoleId(orderId.orEmpty())&&consoleId(shipmentId.orEmpty())&&stockQuantity==null
  else->false}
}
@Serializable internal data class ConsoleRegister(val ownerId:String,val supplier:ConsoleStore,val scope:String,val asOf:String,val timeZone:String,val readOnly:Boolean,val source:String,val totalMatching:Int,val rows:List<ConsoleRow>,val next:String?){
 fun valid(owner:String,view:String,exact:String?)=ownerId==owner&&consoleId(owner)&&supplier.valid()&&scope==view&&readOnly&&asOf.isNotBlank()&&timeZone=="Asia/Dhaka"&&
    source==when(view){"alerts"->"current_listing_stock_threshold";"notices"->"notifications_linked_to_owned_shipments";else->"invalid"}&&view in setOf("alerts","notices")&&totalMatching>=rows.size&&rows.size<=50&&rows.all{it.valid(view)}&&rows.distinctBy{it.id}.size==rows.size&&
    (next==null||next.isNotBlank()&&rows.isNotEmpty())&&(exact==null||next==null&&rows.singleOrNull()?.id==exact)
}
internal interface VerifiedConsoleApi{
 @GET("api/supplier/console")suspend fun overview():Response<OwnerReply<VerifiedConsole>>
 @GET("api/supplier/console")suspend fun register(@Query("view")view:String,@Query("limit")limit:Int?,@Query("after")after:String?=null,@Query("id")id:String?=null):Response<OwnerReply<ConsoleRegister>>
}
