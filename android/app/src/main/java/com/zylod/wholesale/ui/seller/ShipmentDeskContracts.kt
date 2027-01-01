package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

@Serializable internal data class ShipmentCase(val id:String,val kind:String,val title:String,val recordedStatus:String?,val recordedAt:String,val openAs:String){
 fun valid()=authorId(id)&&title.isNotBlank()&&recordedAt.isNotBlank()&&((kind=="own_support_ticket"&&openAs=="seller_ticket")||(kind=="delivered_case_notice"&&openAs=="own_notification"))
}
@Serializable internal data class ShipmentCases(val ownerId:String,val supplierProfileId:String,val orderId:String,val shipmentId:String,val rows:List<ShipmentCase>,val totalMatching:Int,val next:String?,val buyerPrivateEvidenceAvailable:Boolean,val sellerSupportFilingAvailable:Boolean){
 fun valid(o:String,s:String,t:ShipmentRef)=ownerId==o&&supplierProfileId==s&&orderId==t.orderId&&shipmentId==t.shipmentId&&rows.size<=50&&totalMatching>=rows.size&&rows.distinctBy{it.kind to it.id}.size==rows.size&&rows.all{it.valid()}&&!buyerPrivateEvidenceAvailable&&(next==null||rows.isNotEmpty()&&next.isNotBlank())
}
@Serializable internal data class ShipmentTicket(val id:String,val supplierId:String,val relatedShipmentId:String?,val relatedOrderId:String?,val subject:String,val description:String,val status:String,val createdAt:String){
 fun valid(shop:String,t:ShipmentRef,c:ShipmentCase)=c.openAs=="seller_ticket"&&id==c.id&&supplierId==shop&&relatedShipmentId==t.shipmentId&&relatedOrderId==t.orderId&&subject.isNotBlank()&&status.isNotBlank()
}
@Serializable internal data class ShipmentNotice(val id:String,val title:String,val message:String,val timestamp:String,val isRead:Boolean,val relatedShipmentId:String?){
 fun valid(t:ShipmentRef,c:ShipmentCase)=c.openAs=="own_notification"&&id==c.id&&relatedShipmentId==t.shipmentId&&isRead&&title.isNotBlank()&&timestamp.isNotBlank()
}
@Serializable internal data class WholesaleRequestLine(val id:String,val productName:String?,val quantity:Double?,val unit:String?,val specifications:String?=null)
@Serializable internal data class OwnWholesaleQuote(val id:String,val rfqId:String,val supplierId:String,val revision:Int,val quantity:Double?=null,val pricePerUnit:Double?,val totalPrice:Double?,val deliveryDays:Int?,val message:String?,val status:String,val createdAt:String)
@Serializable internal data class ConvertedShipment(val evidence:String,val orderId:String?,val orderNumber:String?,val shipmentId:String?,val status:String?){
 fun target():ShipmentRef?=if(evidence=="verified_shipment"&&orderId!=null&&shipmentId!=null&&status in shipmentStates.drop(1))ShipmentRef(orderId,shipmentId).takeIf{it.valid()}else null
}
@Serializable internal data class WholesaleRequest(val id:String,val title:String,val description:String?,val requestMode:String?,val quantity:Double?,val unit:String?,val targetPrice:Double?,val deliveryCity:String?,val deadline:String?,val status:String,val quoteCount:Int,val itemCount:Int,val items:List<WholesaleRequestLine>,val myQuote:OwnWholesaleQuote?=null,val convertedFulfillment:ConvertedShipment?=null){
 fun valid(shop:String,expected:String?=null)=authorId(id)&&(expected==null||id==expected)&&title.isNotBlank()&&status.isNotBlank()&&quoteCount>=0&&itemCount==items.size&&items.distinctBy{it.id}.size==items.size&&items.all{authorId(it.id)&&(it.quantity==null||it.quantity.isFinite()&&it.quantity>0)}&&
    (myQuote==null||expected!=null&&myQuote.rfqId==id&&myQuote.supplierId==shop&&authorId(myQuote.id)&&myQuote.revision>=0)&&(convertedFulfillment?.target()==null||myQuote?.status=="accepted")
}
@Serializable internal data class WholesaleWindow(val page:Int,val limit:Int,val total:Int,val totalPages:Int)
@Serializable internal data class WholesalePage(val success:Boolean,val data:List<WholesaleRequest>,val pagination:WholesaleWindow){
 fun valid(shop:String,n:Int)=success&&pagination.page==n&&pagination.limit==20&&pagination.total>=data.size&&pagination.totalPages==(pagination.total+19)/20&&data.size<=20&&data.distinctBy{it.id}.size==data.size&&data.all{it.valid(shop)}
}
internal interface ShipmentDeskApi{
 @GET("api/supplier/fulfillment/cases")suspend fun cases(@Query("orderId")o:String,@Query("shipmentId")s:String,@Query("limit")limit:Int=20,@Query("after")after:String?=null):Response<OwnerReply<ShipmentCases>>
 @GET("api/supplier/support/{id}")suspend fun ticket(@Path("id")id:String,@Query("limit")limit:Int=1):Response<OwnerReply<ShipmentTicket>>
 @GET("api/notifications/{id}")suspend fun openNotice(@Path("id")id:String):Response<OwnerReply<ShipmentNotice>>
 @GET("api/supplier/rfqs")suspend fun requests(@Query("page")page:Int,@Query("limit")limit:Int=20,@Query("q")q:String?=null):Response<WholesalePage>
 @GET("api/supplier/rfqs/{id}")suspend fun request(@Path("id")id:String):Response<OwnerReply<WholesaleRequest>>
}
