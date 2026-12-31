package com.zylod.wholesale.ui.delivery

import java.math.BigDecimal
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

@Serializable internal data class DecisionEligibility(val canFile:Boolean,val reason:String)
@Serializable internal data class ServiceStars(val subOrderId:String,val deliveryRating:Int,val supplierRating:Int,val productQualityRating:Int?=null,val comment:String="")
@Serializable internal data class FeedbackReceipt(val id:String,val orderId:String,val subOrderId:String,val supplierId:String,val deliveryRating:Int,val supplierRating:Int,val productQualityRating:Int?,val comment:String,val submittedAt:String,val visibility:String,val publicProductReview:Boolean)
@Serializable internal data class FeedbackModeration(val status:String,val updatedAt:String?)
@Serializable internal data class FeedbackPage(val orderId:String,val subOrderId:String,val supplierId:String,val shipmentStatus:String,val eligibility:DecisionEligibility,val receipt:FeedbackReceipt?,val moderation:FeedbackModeration?)
@Serializable internal data class FeedbackResult(val success:Boolean,val data:FeedbackPage)
@Serializable internal data class GoodsBasis(val unit:String,val baseUnit:String,val bundleSize:Double?)
@Serializable internal data class GoodsIdentity(val productName:String?=null,val productSku:String?=null,val variantSku:String?=null,val variantLabel:String?=null,val recordedSku:String?=null,val evidence:String?=null)
@Serializable internal data class OriginalGoodsLine(val orderItemId:String,val productId:String,val orderedQuantity:Double,val purchaseBasis:GoodsBasis?,val pickingIdentity:GoodsIdentity?,val previousReceived:Double,val remaining:Double?)
@Serializable internal data class MeasuredGoodsLine(val orderItemId:String,val orderedQuantity:Double,val purchaseBasis:GoodsBasis,val previousReceived:Double,val receivedQuantity:Double,val newlyReceived:Double)
@Serializable internal data class GoodsReceipt(val id:String,val source:String,val orderId:String,val subOrderId:String,val supplierId:String,val sequence:Int,val filedAt:String,val lines:List<MeasuredGoodsLine>,val carrierProof:Boolean,val settlementAuthorized:Boolean,val stockChanged:Boolean)
@Serializable internal data class GoodsPage(val orderId:String,val subOrderId:String,val supplierId:String,val shipmentStatus:String,val revision:String,val eligibility:DecisionEligibility,val lines:List<OriginalGoodsLine>,val latestReceipt:GoodsReceipt?)
@Serializable internal data class GoodsPageResult(val success:Boolean,val data:GoodsPage)
@Serializable internal data class GoodsReceiptResult(val success:Boolean,val data:GoodsReceipt)
@Serializable internal data class GoodsLineInput(val orderItemId:String,val receivedQuantity:String)
@Serializable internal data class GoodsDecision(val subOrderId:String,val expectedRevision:String,val confirmedPhysicalCount:Boolean,val lines:List<GoodsLineInput>)
internal interface DecisionApi{
 @GET("api/orders/{order}/service-feedback")suspend fun feedback(@Path("order") order:String,@Query("subOrderId") shipment:String,@Header("Idempotency-Key") prior:String?=null):Response<FeedbackResult>
 @POST("api/orders/{order}/service-feedback")suspend fun fileFeedback(@Path("order") order:String,@Header("Idempotency-Key") key:String,@Body details:ServiceStars):Response<FeedbackResult>
 @GET("api/orders/{order}/goods-receipts")suspend fun goods(@Path("order") order:String,@Query("subOrderId") shipment:String):Response<GoodsPageResult>
 @GET("api/orders/{order}/goods-receipts")suspend fun original(@Path("order") order:String,@Query("subOrderId") shipment:String,@Header("Idempotency-Key") prior:String?,@Query("sequence") sequence:Int?=null):Response<GoodsReceiptResult>
 @POST("api/orders/{order}/goods-receipts")suspend fun fileGoods(@Path("order") order:String,@Header("Idempotency-Key") key:String,@Body details:GoodsDecision):Response<GoodsReceiptResult>
}
internal fun ServiceStars.valid()=subOrderId.isNotBlank()&&deliveryRating in 1..5&&supplierRating in 1..5&&(productQualityRating==null||productQualityRating in 1..5)&&comment.length<=1200
internal fun FeedbackPage.checked(r:ShipmentRoute):Boolean{
 if(orderId!=r.order||subOrderId!=r.shipment||supplierId.isBlank())return false
 val f=receipt?:return moderation==null&&eligibility.canFile==(shipmentStatus=="delivered")&&eligibility.reason==if(eligibility.canFile)"eligible" else "shipment_not_delivered"
 return !eligibility.canFile&&eligibility.reason=="already_filed"&&f.id.isNotBlank()&&f.orderId==orderId&&f.subOrderId==subOrderId&&f.supplierId==supplierId&&
  f.visibility=="private"&&!f.publicProductReview&&whenMs(f.submittedAt)!=null&&ServiceStars(subOrderId,f.deliveryRating,f.supplierRating,f.productQualityRating,f.comment).valid()
}
internal fun FeedbackReceipt.matches(v:ServiceStars)=subOrderId==v.subOrderId&&deliveryRating==v.deliveryRating&&supplierRating==v.supplierRating&&productQualityRating==v.productQualityRating&&comment==v.comment.trim()
internal fun measured(s:String):BigDecimal?{
 val latin=s.trim().map{if(it in '০'..'৯')'0'+(it-'০') else it}.joinToString("")
 if(latin.length>32||!Regex("(?:[0-9]+(?:[.][0-9]+)?|[.][0-9]+)").matches(latin))return null
 return latin.toBigDecimalOrNull()?.stripTrailingZeros()?.takeIf{it.signum()>=0&&it.scale()<=2&&it<=BigDecimal("1000000000")}
}
private fun count(n:Double):BigDecimal?=if(n.isFinite()&&n>=0)measured(BigDecimal.valueOf(n).toPlainString()) else null
internal fun GoodsBasis.valid()=baseUnit.isNotBlank()&&(bundleSize==null&&unit==baseUnit||bundleSize!=null&&bundleSize.isFinite()&&bundleSize>1&&unit=="bundle")
internal fun GoodsPage.checked(r:ShipmentRoute):Boolean{
 if(orderId!=r.order||subOrderId!=r.shipment||supplierId.isBlank()||!Regex("v1-[0-9a-f]{64}").matches(revision)||lines.size>500||lines.distinctBy{it.orderItemId}.size!=lines.size)return false
 if(latestReceipt!=null&&!latestReceipt.checked(r))return false
 if(!eligibility.canFile)return true
 return shipmentStatus=="delivered"&&eligibility.reason=="eligible"&&lines.isNotEmpty()&&lines.all{line->
   val ord=count(line.orderedQuantity);val old=count(line.previousReceived);val left=line.remaining?.let(::count)
   line.orderItemId.isNotBlank()&&line.productId.isNotBlank()&&line.purchaseBasis?.valid()==true&&ord!=null&&ord.signum()>0&&old!=null&&left!=null&&old.add(left).compareTo(ord)==0}
}
internal fun GoodsPage.decision(entries:Map<String,String>,confirmed:Boolean):GoodsDecision?{
 if(!confirmed||!eligibility.canFile||!checked(ShipmentRoute(orderId,subOrderId))||entries.keys!=lines.map{it.orderItemId}.toSet())return null
 var advanced=false;val values=lines.map{line->val value=measured(entries.getValue(line.orderItemId))?:return null
    val previous=count(line.previousReceived)?:return null;val ordered=count(line.orderedQuantity)?:return null
    if(value<previous||value>ordered)return null;if(value>previous)advanced=true
    GoodsLineInput(line.orderItemId,value.toPlainString())}
 return if(advanced)GoodsDecision(subOrderId,revision,true,values)else null
}
internal fun GoodsReceipt.checked(r:ShipmentRoute):Boolean{
 if(id.isBlank()||orderId!=r.order||subOrderId!=r.shipment||supplierId.isBlank()||sequence<1||source!="buyer_physical_count"||carrierProof||settlementAuthorized||stockChanged||whenMs(filedAt)==null||lines.isEmpty()||lines.distinctBy{it.orderItemId}.size!=lines.size)return false
 return lines.all{line->val n=count(line.orderedQuantity);val p=count(line.previousReceived);val got=count(line.receivedQuantity);val add=count(line.newlyReceived)
 line.orderItemId.isNotBlank()&&line.purchaseBasis.valid()&&n!=null&&n.signum()>0&&p!=null&&got!=null&&add!=null&&p<=got&&got<=n&&p.add(add).compareTo(got)==0}&&lines.any{it.newlyReceived>0}
}
internal fun GoodsReceipt.matches(p:GoodsPage,v:GoodsDecision)=checked(ShipmentRoute(p.orderId,p.subOrderId))&&supplierId==p.supplierId&&sequence==(p.latestReceipt?.sequence?:0)+1&&
 v.lines.size==lines.size&&lines.all{m->val old=p.lines.singleOrNull{it.orderItemId==m.orderItemId};val submitted=v.lines.singleOrNull{it.orderItemId==m.orderItemId}
 old!=null&&submitted!=null&&old.purchaseBasis==m.purchaseBasis&&old.orderedQuantity==m.orderedQuantity&&old.previousReceived==m.previousReceived&&measured(submitted.receivedQuantity)?.compareTo(count(m.receivedQuantity))==0}
