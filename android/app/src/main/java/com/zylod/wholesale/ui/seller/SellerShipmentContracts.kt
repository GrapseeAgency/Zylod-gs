package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.security.MessageDigest
import java.util.UUID

private fun shipRevision(value:String)=value.matches(Regex("[0-9a-f]{64}"))
internal val shipmentStates=listOf("all","pending","confirmed","packed","shipped","delivered","cancelled","returned")
private val orderedNext=mapOf("pending" to "confirmed","confirmed" to "packed","packed" to "shipped")
@Serializable internal data class ShipmentRef(val orderId:String,val shipmentId:String){fun valid()=authorId(orderId)&&authorId(shipmentId)}
@Serializable internal data class ShipmentPick(val evidence:String,val productName:String,val variantLabel:String?,val optionEvidence:String,val productSku:String?,val variantSku:String?,val recordedSku:String?){
 fun valid()=evidence=="order_time"&&productName.isNotBlank()&&optionEvidence in setOf("recorded_option","listing_only","unknown")&&(optionEvidence!="recorded_option"||!variantLabel.isNullOrBlank())
}
@Serializable internal data class ShipmentBasis(val unit:String,val baseUnit:String,val bundleSize:Double?){fun valid()=unit.isNotBlank()&&baseUnit.isNotBlank()&&(bundleSize==null||bundleSize.isFinite()&&bundleSize>0)}
@Serializable internal data class ShipmentLine(val id:String,val productId:String,val variantId:String?,val quantity:Double,val unitPrice:Double,val totalPrice:Double,val pickingIdentity:ShipmentPick?,val purchaseBasis:ShipmentBasis?){
 fun valid()=authorId(id)&&authorId(productId)&&(variantId==null||authorId(variantId))&&listOf(quantity,unitPrice,totalPrice).all{it.isFinite()&&it>=0}&&pickingIdentity?.valid()!=false&&purchaseBasis?.valid()!=false
 fun pickable()=valid()&&quantity>0&&pickingIdentity!=null&&purchaseBasis!=null&&(variantId==null||pickingIdentity.optionEvidence=="recorded_option")
}
@Serializable internal data class ShipmentPlace(val fromSnapshot:Boolean,val contactName:String?,val companyName:String?,val addressLine1:String?,val addressLine2:String?,val city:String?,val district:String?,val upazila:String?,val postalCode:String?,val country:String?,val contactPhone:String?)
@Serializable internal data class ShipmentGroup(val unit:String,val baseUnit:String,val bundleSize:Double?,val quantity:String,val lineCount:Int)
@Serializable internal data class ShipmentCounts(val lineCount:Int,val unaggregatedLineCount:Int,val groups:List<ShipmentGroup>){
 fun valid()=lineCount>=0&&unaggregatedLineCount in 0..lineCount&&groups.all{it.lineCount>0&&it.unit.isNotBlank()&&it.baseUnit.isNotBlank()&&it.quantity.toBigDecimalOrNull()?.signum()==1}&&groups.sumOf{it.lineCount}+unaggregatedLineCount==lineCount
}
@Serializable internal data class ShopShipment(val orderId:String,val shipmentId:String,val supplierProfileId:String,val orderNumber:String,val status:String,val createdAt:String,val updatedAt:String,val sellerGoodsSubtotal:Double,val sellerCampaignDiscount:Double,val recordedFreight:Double?,val recordedShippingMethod:String?,val parentPaymentStatus:String,val paymentGate:String,val paymentStatusScope:String,val trackingNumber:String?,val nextMilestone:String?,val nextMilestoneUnavailable:String?,val quantitySummary:ShipmentCounts,val financialSettlementRecorded:Boolean,val stockChanged:Boolean,val buyerAcceptanceRecorded:Boolean,val independentCarrierScan:Boolean,val lineCount:Int?=null,val lines:List<ShipmentLine>?=null,val originalDestination:ShipmentPlace?=null){
 fun ref()=ShipmentRef(orderId,shipmentId)
 fun valid(shop:String,exact:Boolean):Boolean{
    val allowed=nextMilestone?.let{it==orderedNext[status]&&nextMilestoneUnavailable==null&&paymentGate!="not_ready"}?:(!nextMilestoneUnavailable.isNullOrBlank())
    return ref().valid()&&authorId(shop)&&supplierProfileId==shop&&orderNumber.isNotBlank()&&status in shipmentStates.drop(1)&&createdAt.isNotBlank()&&updatedAt.isNotBlank()&&listOfNotNull(sellerGoodsSubtotal,sellerCampaignDiscount,recordedFreight).all{it.isFinite()&&it>=0}&&
     paymentStatusScope=="parent_flag_not_seller_settlement"&&paymentGate in setOf("parent_marked_paid","unpaid_cod_recorded","not_ready")&&(!financialSettlementRecorded&&!stockChanged&&!buyerAcceptanceRecorded&&!independentCarrierScan)&&allowed&&quantitySummary.valid()&&
     if(exact)lines!=null&&quantitySummary.lineCount==lines.size&&lines.all{it.valid()}&&lines.distinctBy{it.id}.size==lines.size&&originalDestination?.fromSnapshot!=false&&(nextMilestone==null||lines.isNotEmpty()&&lines.all{it.pickable()}) else lineCount==quantitySummary.lineCount&&lines==null&&originalDestination==null
 }
}
@Serializable internal data class ShipmentPage(val ownerId:String,val supplierProfileId:String,val status:String,val q:String,val orderId:String?,val totalMatching:Int,val rows:List<ShopShipment>,val next:String?){
 fun valid(o:String,s:String?,state:String,query:String,oid:String?)=ownerId==o&&authorId(supplierProfileId)&&(s==null||s==supplierProfileId)&&status==state&&q==query.trim()&&orderId==oid&&totalMatching>=rows.size&&rows.size<=50&&rows.all{it.valid(supplierProfileId,false)&&(oid==null||oid==it.orderId)&&(state=="all"||it.status==state)}&&rows.distinctBy{it.ref()}.size==rows.size&&(next==null||rows.isNotEmpty()&&next.isNotBlank())
}
@Serializable internal data class ExactShipment(val ownerId:String,val supplierProfileId:String,val row:ShopShipment){
 fun valid(o:String,s:String?,t:ShipmentRef)=ownerId==o&&(s==null||s==supplierProfileId)&&row.valid(supplierProfileId,true)&&row.ref()==t
}
@Serializable internal data class MilestoneIntent(val orderId:String,val shipmentId:String,val to:String,val note:String?=null,val trackingNumber:String?=null){
 fun valid(row:ShopShipment)=row.ref()==ShipmentRef(orderId,shipmentId)&&row.nextMilestone==to&&to in orderedNext.values&&(note==null||note.trim()==note&&note.length in 1..500)&&(trackingNumber==null||to=="shipped"&&trackingNumber.trim()==trackingNumber&&trackingNumber.length in 1..120)
}
@Serializable internal data class MilestoneReview(val source:String,val ownerId:String,val supplierProfileId:String,val row:ShopShipment,val proposed:MilestoneIntent,val from:String,val to:String,val waybillAfter:String?,val financialSettlementRecorded:Boolean,val stockChanged:Boolean,val buyerAcceptanceRecorded:Boolean,val independentCarrierScan:Boolean,val reviewRevision:String){
 fun valid(d:ExactShipment,b:MilestoneIntent)=source=="seller_milestone_review"&&ownerId==d.ownerId&&supplierProfileId==d.supplierProfileId&&row==d.row&&proposed==b&&b.valid(row)&&from==row.status&&to==b.to&&waybillAfter==(b.trackingNumber?:row.trackingNumber)&&!financialSettlementRecorded&&!stockChanged&&!buyerAcceptanceRecorded&&!independentCarrierScan&&shipRevision(reviewRevision)
}
@Serializable internal data class CancelIntent(val orderId:String,val shipmentId:String,val reason:String)
@Serializable internal data class RestoreLine(val lineId:String,val productId:String,val variantId:String?,val originalPicking:ShipmentPick,val purchaseBasis:ShipmentBasis,val quantity:Double,val productBefore:Double,val productAfter:Double,val optionBefore:Double?,val optionAfter:Double?,val soldBefore:Double,val soldAfter:Double,val inventoryRevision:Int){
 fun matches(l:ShipmentLine)=lineId==l.id&&productId==l.productId&&variantId==l.variantId&&originalPicking==l.pickingIdentity&&purchaseBasis==l.purchaseBasis&&quantity==l.quantity&&inventoryRevision>=0&&restored(productBefore,quantity,productAfter)&&restored(soldAfter,quantity,soldBefore)&&(if(variantId==null)optionBefore==null&&optionAfter==null else optionBefore!=null&&optionAfter!=null&&restored(optionBefore,quantity,optionAfter))
 private fun restored(a:Double,b:Double,c:Double)=a.isFinite()&&b.isFinite()&&c.isFinite()&&a>=0&&b>0&&c>=0&&a.toBigDecimal().add(b.toBigDecimal()).compareTo(c.toBigDecimal())==0
}
@Serializable internal data class CancelReview(val ownerId:String,val supplierProfileId:String,val orderId:String,val shipmentId:String,val orderNumber:String,val from:String,val source:String,val reason:String,val stockRestorations:List<RestoreLine>,val sellerGoodsSubtotal:Double,val sellerRecordedFreight:Double?,val orderChargeReduction:Double,val pendingInstructionEffect:String,val activeAssignmentsClosed:Int,val refundIssued:Boolean,val transferInitiated:Boolean,val buyerAcceptanceRecorded:Boolean,val reviewRevision:String){
 fun valid(d:ExactShipment,b:CancelIntent)=ownerId==d.ownerId&&supplierProfileId==d.supplierProfileId&&source=="seller_cancellation_review"&&from==d.row.status&&from in setOf("pending","confirmed")&&d.row.parentPaymentStatus=="unpaid"&&orderId==d.row.orderId&&shipmentId==d.row.shipmentId&&orderNumber==d.row.orderNumber&&b==CancelIntent(orderId,shipmentId,reason)&&reason.trim()==reason&&reason.length in 3..500&&
 sellerGoodsSubtotal==d.row.sellerGoodsSubtotal&&sellerRecordedFreight==d.row.recordedFreight&&orderChargeReduction.isFinite()&&orderChargeReduction>=0&&pendingInstructionEffect in setOf("none","close_unpaid_instructions","reduce_unpaid_instructions")&&activeAssignmentsClosed>=0&&!refundIssued&&!transferInitiated&&!buyerAcceptanceRecorded&&shipRevision(reviewRevision)&&
 !d.row.lines.isNullOrEmpty()&&d.row.lines.size==stockRestorations.size&&stockRestorations.distinctBy{it.lineId}.size==stockRestorations.size&&d.row.lines.all{l->stockRestorations.any{it.matches(l)}}
}
internal fun shipmentDigest(s:String)=MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
@Serializable internal data class ShipmentOriginalKey(val owner:String,val shop:String,val ref:ShipmentRef,val kind:String,val key:String,val revision:String,val from:String,val to:String,val intentHash:String,val pickHash:String){
 fun valid()=authorId(owner)&&authorId(shop)&&ref.valid()&&kind in setOf("milestone","cancel")&&key.matches(Regex("[a-zA-Z0-9_-]{16,100}"))&&listOf(revision,intentHash,pickHash).all{shipRevision(it)}&&(if(kind=="cancel")from in setOf("pending","confirmed")&&to=="cancelled"else orderedNext[from]==to)
 companion object{
   fun milestone(p:MilestoneReview)=ShipmentOriginalKey(p.ownerId,p.supplierProfileId,p.row.ref(),"milestone",UUID.randomUUID().toString(),p.reviewRevision,p.from,p.to,shipmentDigest(JsonArray(listOf(p.proposed.note,p.waybillAfter).map{it?.let(::JsonPrimitive)?:JsonNull}).toString()),shipmentDigest(Json.encodeToString(kotlinx.serialization.builtins.ListSerializer(ShipmentLine.serializer()),p.row.lines.orEmpty())))
   fun cancel(p:CancelReview)=ShipmentOriginalKey(p.ownerId,p.supplierProfileId,ShipmentRef(p.orderId,p.shipmentId),"cancel",UUID.randomUUID().toString(),p.reviewRevision,p.from,"cancelled",shipmentDigest(p.reason),shipmentDigest(Json.encodeToString(kotlinx.serialization.builtins.ListSerializer(RestoreLine.serializer()),p.stockRestorations)))
 }
}
@Serializable internal data class MilestoneOriginal(val ownerId:String,val supplierProfileId:String,val orderId:String,val shipmentId:String,val orderNumber:String,val from:String,val to:String,val source:String,val recordedBy:String,val note:String?,val trackingNumber:String?,val recordedAt:String,val timelineId:String,val originalPickingLines:List<ShipmentLine>,val financialSettlementRecorded:Boolean,val stockChanged:Boolean,val buyerAcceptanceRecorded:Boolean,val independentCarrierScan:Boolean){
 fun matches(k:ShipmentOriginalKey)=k.valid()&&k.kind=="milestone"&&k.owner==ownerId&&k.shop==supplierProfileId&&k.ref==ShipmentRef(orderId,shipmentId)&&k.from==from&&k.to==to&&recordedBy=="participating_seller"&&source=="seller_milestone_original"&&recordedAt.isNotBlank()&&authorId(timelineId)&&
  !financialSettlementRecorded&&!stockChanged&&!buyerAcceptanceRecorded&&!independentCarrierScan&&k.intentHash==shipmentDigest(JsonArray(listOf(note,trackingNumber).map{it?.let(::JsonPrimitive)?:JsonNull}).toString())&&k.pickHash==shipmentDigest(Json.encodeToString(kotlinx.serialization.builtins.ListSerializer(ShipmentLine.serializer()),originalPickingLines))
}
@Serializable internal data class CancelOriginal(val ownerId:String,val supplierProfileId:String,val orderId:String,val shipmentId:String,val orderNumber:String,val from:String,val to:String,val source:String,val reason:String,val stockRestorations:List<RestoreLine>,val orderChargeReduction:Double,val pendingInstructionEffect:String,val activeAssignmentsClosed:Int,val refundIssued:Boolean,val transferInitiated:Boolean,val buyerAcceptanceRecorded:Boolean,val reviewedRevision:String,val recordedAt:String,val timelineId:String){
 fun matches(k:ShipmentOriginalKey)=k.valid()&&k.kind=="cancel"&&k.owner==ownerId&&k.shop==supplierProfileId&&k.ref==ShipmentRef(orderId,shipmentId)&&k.from==from&&k.to==to&&k.revision==reviewedRevision&&source=="seller_cancellation_original"&&recordedAt.isNotBlank()&&authorId(timelineId)&&!refundIssued&&!transferInitiated&&!buyerAcceptanceRecorded&&k.intentHash==shipmentDigest(reason)&&k.pickHash==shipmentDigest(Json.encodeToString(kotlinx.serialization.builtins.ListSerializer(RestoreLine.serializer()),stockRestorations))
}
internal interface SellerShipmentsApi{
 @GET("api/supplier/fulfillment")suspend fun page(@Query("status")state:String,@Query("q")q:String?,@Query("orderId")orderId:String?,@Query("limit")limit:Int=20,@Query("after")after:String?=null):Response<OwnerReply<ShipmentPage>>
 @GET("api/supplier/fulfillment")suspend fun selected(@Query("shipmentId")sid:String,@Query("orderId")oid:String):Response<OwnerReply<ExactShipment>>
 @POST("api/supplier/fulfillment/milestone/review")suspend fun preview(@Body b:MilestoneIntent):Response<OwnerReply<MilestoneReview>>
 @POST("api/supplier/fulfillment/milestone/file")suspend fun milestone(@Header("Idempotency-Key")key:String,@Body b:JsonObject):Response<OwnerReply<MilestoneOriginal>>
 @GET("api/supplier/fulfillment/milestone/receipt")suspend fun milestoneOriginal(@Header("Idempotency-Key")key:String):Response<OwnerReply<MilestoneOriginal>>
 @POST("api/supplier/fulfillment/cancel/review")suspend fun cancelPreview(@Body b:CancelIntent):Response<OwnerReply<CancelReview>>
 @POST("api/supplier/fulfillment/cancel/file")suspend fun cancel(@Header("Idempotency-Key")key:String,@Body b:JsonObject):Response<OwnerReply<CancelOriginal>>
 @GET("api/supplier/fulfillment/cancel/receipt")suspend fun cancelOriginal(@Header("Idempotency-Key")key:String):Response<OwnerReply<CancelOriginal>>
}

internal fun milestoneBody(p:MilestoneReview)=buildJsonObject{
 put("orderId",p.proposed.orderId);put("shipmentId",p.proposed.shipmentId);put("to",p.to);p.proposed.note?.let{put("note",it)};p.proposed.trackingNumber?.let{put("trackingNumber",it)};put("reviewRevision",p.reviewRevision);put("confirmMilestone",true)
}
internal fun cancellationBody(p:CancelReview)=buildJsonObject{put("orderId",p.orderId);put("shipmentId",p.shipmentId);put("reason",p.reason);put("reviewRevision",p.reviewRevision);put("confirmCancel",true)}
