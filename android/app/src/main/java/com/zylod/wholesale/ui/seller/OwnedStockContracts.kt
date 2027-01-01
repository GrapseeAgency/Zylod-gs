package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.data.api.normalizedQuantityInput
import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
import java.math.BigDecimal
import java.security.MessageDigest
import java.util.UUID

internal val stockFilters=listOf("all","public","unpublished","low","out")
internal fun stockGrid(v:Double)=v.isFinite()&&v>=0&&BigDecimal.valueOf(v).stripTrailingZeros().scale()<=2
private fun sum(a:Double,b:Double,c:Double)=stockGrid(a)&&stockGrid(b)&&stockGrid(c)&&BigDecimal.valueOf(a).add(BigDecimal.valueOf(b)).compareTo(BigDecimal.valueOf(c))==0
private fun qtyInput(v:String):Double?=runCatching{val s=normalizedQuantityInput(v.trim());require(s.length<=48&&s.matches(Regex("[0-9]{1,10}([.][0-9]{1,2}0*)?")));BigDecimal(s).takeIf{it.signum()>0&&it<=BigDecimal("1000000000")}?.toDouble()}.getOrNull()
private fun digestReason(v:String)=MessageDigest.getInstance("SHA-256").digest(v.toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
@Serializable internal data class StockTarget(val productId:String,val variantId:String?){fun valid()=authorId(productId)&&(variantId==null||authorId(variantId))}
@Serializable internal data class StockSku(val productId:String,val variantId:String?,val productName:String,val productSku:String?,val variantName:String?,val variantValue:String?,val variantSku:String?,val unit:String,val bundleSize:Double?,val listingActive:Boolean,val listingApproved:Boolean,
 val catalogQuantity:Double?,val productTotal:Double?,val inventoryRevision:Int,val quantityBasis:String,val threshold:Double?,val thresholdSource:String,val alert:String,val reservedQuantity:Double?,val reservationSource:String,val physicalOnHand:Double?,val locationReservationEnabled:Boolean){
 fun id()=StockTarget(productId,variantId)
 fun valid()=id().valid()&&productName.isNotBlank()&&unit.isNotBlank()&&inventoryRevision>=0&&reservedQuantity==null&&physicalOnHand==null&&!locationReservationEnabled&&reservationSource=="not_recorded"&&thresholdSource in setOf("seller_setting","platform_default")&&(threshold==null||threshold.isFinite()&&threshold>=0)&&when(quantityBasis){
    "unconfirmed"->catalogQuantity==null&&productTotal==null&&alert=="unconfirmed"
    "marketplace_catalog"->catalogQuantity!=null&&productTotal!=null&&stockGrid(catalogQuantity)&&stockGrid(productTotal)&&catalogQuantity<=productTotal&&(variantId!=null||catalogQuantity==productTotal)&&threshold!=null&&alert==(if(catalogQuantity==0.0)"out"else if(catalogQuantity<=threshold)"low"else "in_stock")
    else->false}
}
@Serializable internal data class StockWindow(val ownerId:String,val supplierProfileId:String,val state:String,val q:String,val totalMatching:Int,val rows:List<StockSku>,val next:String?){
 fun valid(o:String,shop:String?,f:String,query:String)=ownerId==o&&authorId(supplierProfileId)&&(shop==null||shop==supplierProfileId)&&state==f&&q==query.trim()&&totalMatching>=rows.size&&rows.size<=50&&rows.all{it.valid()}&&rows.distinctBy{it.id()}.size==rows.size&&(next==null||next.isNotBlank()&&rows.isNotEmpty())
}
@Serializable internal data class WarehouseAmount(val warehouseId:String,val name:String,val active:Boolean,val lastRecordedQuantity:Double?,val currentQuantity:Double?)
@Serializable internal data class StockAllocation(val status:String,val locations:List<WarehouseAmount>,val currentUnallocatedQuantity:Double?,val lastReconciledAt:String?,val reservationsEnabled:Boolean){
 fun valid(row:StockSku)=!reservationsEnabled&&status in setOf("current","needs_reconciliation","unrecorded","aggregate_mismatch")&&locations.distinctBy{it.warehouseId}.size==locations.size&&locations.all{authorId(it.warehouseId)&&it.name.isNotBlank()&&(it.lastRecordedQuantity==null||stockGrid(it.lastRecordedQuantity))&&
   (if(status!="current"||!it.active)it.currentQuantity==null else it.currentQuantity!=null&&stockGrid(it.currentQuantity))}&&if(status=="current")currentUnallocatedQuantity!=null&&stockGrid(currentUnallocatedQuantity)&&row.catalogQuantity!=null&&locations.mapNotNull{it.currentQuantity}.fold(BigDecimal.valueOf(currentUnallocatedQuantity)){a,v->a+BigDecimal.valueOf(v)}.compareTo(BigDecimal.valueOf(row.catalogQuantity))==0 else currentUnallocatedQuantity==null
}
@Serializable internal data class StockDetail(val ownerId:String,val supplierProfileId:String,val row:StockSku,val warehouse:StockAllocation){fun valid(o:String,s:String?,target:StockTarget)=ownerId==o&&authorId(supplierProfileId)&&(s==null||s==supplierProfileId)&&target==row.id()&&row.valid()&&warehouse.valid(row)}
@Serializable internal data class StockEvent(val id:String,val line:Int,val at:String?,val actorId:String?,val actorRole:String?,val source:String,val before:Double?,val after:Double?,val reason:String?)
@Serializable internal data class StockArchive(val ownerId:String,val supplierProfileId:String,val productId:String,val variantId:String?,val scope:String,val totalMatching:Int,val rows:List<StockEvent>,val next:String?){
 fun valid(o:String,shop:String,t:StockTarget)=ownerId==o&&shop==supplierProfileId&&productId==t.productId&&variantId==t.variantId&&scope=="retained_adjustments_only"&&totalMatching>=rows.size&&rows.size<=50&&rows.distinctBy{it.id to it.line}.size==rows.size&&(next==null||rows.isNotEmpty())&&
   rows.all{it.id.isNotBlank()&&it.line>=0&&(it.actorId==null||it.actorId==o)&&(it.before==null||stockGrid(it.before))&&(it.after==null||stockGrid(it.after))}
}
@Serializable internal data class RestockIntent(val productId:String,val variantId:String?,val quantity:String,val reason:String){
 fun valid()=StockTarget(productId,variantId).valid()&&qtyInput(quantity)!=null&&reason==reason.trim()&&reason.length in 3..300
}
@Serializable internal data class RestockReview(val ownerId:String,val supplierProfileId:String,val row:StockSku,val quantity:Double,val reason:String,val before:Double,val after:Double,val productBefore:Double,val productAfter:Double,val warehouseAllocationChanged:Boolean,val orderCreated:Boolean,val reviewRevision:String){
 fun valid(d:StockDetail,i:RestockIntent)=i.valid()&&ownerId==d.ownerId&&supplierProfileId==d.supplierProfileId&&row==d.row&&row.id()==StockTarget(i.productId,i.variantId)&&row.catalogQuantity==before&&row.productTotal==productBefore&&qtyInput(i.quantity)==quantity&&reason==i.reason&&sum(before,quantity,after)&&sum(productBefore,quantity,productAfter)&&!warehouseAllocationChanged&&!orderCreated&&reviewRevision.matches(Regex("[0-9a-f]{64}"))
}
@Serializable internal data class RestockFile(val productId:String,val variantId:String?,val quantity:String,val reason:String,val reviewRevision:String,val confirmRestock:Boolean=true)
@Serializable internal data class RestockOriginal(val ownerId:String,val supplierProfileId:String,val productId:String,val variantId:String?,val productName:String,val productSku:String?,val variantName:String?,val variantValue:String?,val variantSku:String?,val unit:String,val bundleSize:Double?,val source:String,val reason:String,val quantity:Double,val before:Double,val after:Double,val productBefore:Double,val productAfter:Double,val inventoryRevisionBefore:Int,val inventoryRevisionAfter:Int,val warehouseCountFiled:Boolean,val reservationCreated:Boolean,val recordedAt:String)
@Serializable internal data class RestockKey(val owner:String,val shop:String,val target:StockTarget,val key:String,val reasonHash:String,val before:Double,val quantity:Double,val after:Double,val productBefore:Double,val productAfter:Double,val revision:Int){
 fun valid()=authorId(owner)&&authorId(shop)&&target.valid()&&key.matches(Regex("[a-zA-Z0-9_-]{16,100}"))&&reasonHash.matches(Regex("[a-f0-9]{64}"))&&quantity>0&&sum(before,quantity,after)&&sum(productBefore,quantity,productAfter)&&revision>=0
 fun matches(r:RestockOriginal)=valid()&&r.ownerId==owner&&r.supplierProfileId==shop&&r.productId==target.productId&&r.variantId==target.variantId&&sourceOk(r)&&digestReason(r.reason)==reasonHash&&r.quantity==quantity&&r.before==before&&r.after==after&&r.productBefore==productBefore&&r.productAfter==productAfter&&r.inventoryRevisionBefore==revision&&r.inventoryRevisionAfter==revision+1&&r.recordedAt.isNotBlank()
 private fun sourceOk(r:RestockOriginal)=r.source=="reviewed_seller_restock"&&!r.warehouseCountFiled&&!r.reservationCreated
 companion object{fun from(r:RestockReview)=RestockKey(r.ownerId,r.supplierProfileId,r.row.id(),UUID.randomUUID().toString(),digestReason(r.reason),r.before,r.quantity,r.after,r.productBefore,r.productAfter,r.row.inventoryRevision)}
}
internal interface OwnedStockApi{
 @GET("api/supplier/inventory/register")suspend fun window(@Query("state")state:String,@Query("q")query:String?,@Query("limit")limit:Int=20,@Query("after")after:String?=null):Response<OwnerReply<StockWindow>>
 @GET("api/supplier/inventory/register")suspend fun exact(@Query("productId")id:String,@Query("variantId")variant:String?):Response<OwnerReply<StockDetail>>
 @GET("api/supplier/inventory/history")suspend fun events(@Query("productId")id:String,@Query("variantId")variant:String?,@Query("limit")limit:Int=20,@Query("after")after:String?=null):Response<OwnerReply<StockArchive>>
 @POST("api/supplier/inventory/restock/review")suspend fun preview(@Body b:RestockIntent):Response<OwnerReply<RestockReview>>
 @POST("api/supplier/inventory/restock/file")suspend fun file(@Header("Idempotency-Key")key:String,@Body b:RestockFile):Response<OwnerReply<RestockOriginal>>
 @GET("api/supplier/inventory/restock/receipt")suspend fun receipt(@Header("Idempotency-Key")key:String):Response<OwnerReply<RestockOriginal>>
}
