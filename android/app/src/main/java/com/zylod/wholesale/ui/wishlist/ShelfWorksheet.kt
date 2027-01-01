package com.zylod.wholesale.ui.wishlist

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.math.BigDecimal
import java.math.RoundingMode
import java.util.UUID

private fun JsonObject.text(k:String)=(this[k] as? JsonPrimitive)?.takeIf{it.isString}?.content
private fun okNumber(x:Double)=x.isFinite()&&x>=0
private fun pos(x:Double)=x.isFinite()&&x>0
internal fun shelfGoods(price:Double,q:Double)=BigDecimal.valueOf(price).multiply(BigDecimal.valueOf(q)).setScale(2,RoundingMode.HALF_UP)
@Serializable internal data class WorksheetTier(val minQty:Double,val maxQty:Double?,val pricePerUnit:Double)
@Serializable internal data class WorksheetOption(val id:String,val variantName:String,val variantValue:String,val sku:String?,val stockQuantity:Double,val priceOverride:Double?,val reviewedItem:JsonObject?)
@Serializable internal data class WorksheetProduct(val id:String,val supplierId:String,val name:String,val sku:String?,val currency:String,val unit:String,val bundleSize:Double?,val stockQuantity:Double,
 val moq:Double,val maxOrderQty:Double?,val basePrice:Double,val isApproved:Boolean,val isActive:Boolean,val requiresVariant:Boolean,val reviewedItem:JsonObject?,
 val buyingOptions:List<WorksheetOption>,val priceTiers:List<WorksheetTier>){
 fun available()=id.isNotBlank()&&name.isNotBlank()&&supplierId.isNotBlank()&&isApproved&&isActive&&currency=="BDT"&&unit.isNotBlank()&&(bundleSize==null||bundleSize.isFinite()&&bundleSize>=1)&&pos(moq)&&okNumber(stockQuantity)&&(maxOrderQty==null||pos(maxOrderQty))
}
@Serializable internal data class WorksheetSource(val id:String,val buyerId:String,val productId:String,val product:WorksheetProduct){
 fun line(owner:String,variant:String?,raw:String):SheetLine?{
    val p=product;if(!p.available()||buyerId!=owner||id.isBlank()||productId!=p.id)return null
    val q=savedMoveQuantity(raw)?.toDoubleOrNull()?.takeIf{pos(it)&&it<=10000&&it>=p.moq&&it<=p.stockQuantity&&(p.maxOrderQty==null||it<=p.maxOrderQty)}?:return null
    val opt=variant?.let{v->p.buyingOptions.singleOrNull{it.id==v}}
    if(p.requiresVariant!=(opt!=null)||variant!=opt?.id||opt!=null&&(!okNumber(opt.stockQuantity)||q>opt.stockQuantity))return null
    val item=(if(p.requiresVariant)opt?.reviewedItem else p.reviewedItem)?:return null
    if(item.text("productId")!=p.id||item.text("supplierId")!=p.supplierId||item.text("productName")!=p.name||item.text("productSku")!=p.sku||
       item.text("variantId")!=variant||item.text("variantSku")!=opt?.sku||item.text("baseUnit")!=p.unit||item.text("unit").isNullOrBlank()||
       (item["bundleSize"] as? JsonPrimitive)?.doubleOrNull!=p.bundleSize||item.text("selection")!=(if(variant==null)"listing"else"variant"))return null
    val matched=p.priceTiers.filter{q>=it.minQty&&(it.maxQty==null||q<=it.maxQty)}.map{it.pricePerUnit}.distinct()
    val price=opt?.priceOverride?:(if(matched.isEmpty())p.basePrice else matched.singleOrNull())?:return null
    if(!pos(price)||BigDecimal.valueOf(price).stripTrailingZeros().scale()>2)return null
    return SheetLine(id,p.id,variant,q,item,price)
 }
}
@Serializable internal data class WorksheetSourceReply(val success:Boolean,val data:List<WorksheetSource>)
@Serializable internal data class SheetLine(val wishlistItemId:String,val productId:String,val variantId:String?,val quantity:Double,val expectedItem:JsonObject,
 val expectedUnitPrice:Double,val expectedCurrency:String="BDT"){
 val name get()=expectedItem.text("productName")?:productId
 val sku get()=expectedItem.text("variantSku")?:expectedItem.text("productSku")
 val baseUnit get()=expectedItem.text("baseUnit")
 val pack get()=(expectedItem["bundleSize"] as? JsonPrimitive)?.doubleOrNull
 val unit get()=expectedItem.text("unit")
 fun valid()=wishlistItemId.isNotBlank()&&productId.isNotBlank()&&expectedItem.text("productId")==productId&&expectedItem.text("variantId")==variantId&&
    expectedItem.text("selection")==if(variantId==null)"listing"else"variant"
 fun amountsValid()=expectedCurrency=="BDT"&&pos(expectedUnitPrice)&&pos(quantity)&&quantity<=10000&&
    savedMoveQuantity(BigDecimal.valueOf(quantity).toPlainString())!=null&&BigDecimal.valueOf(expectedUnitPrice).stripTrailingZeros().scale()<=2
}
@Serializable internal data class FrozenSheet(val owner:String,val key:String,val items:List<SheetLine>){
 fun valid()=owner.isNotBlank()&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))&&items.size in 1..50&&items.all{it.valid()&&it.amountsValid()}&&items.distinctBy{it.wishlistItemId}.size==items.size
 companion object{fun from(owner:String,lines:List<SheetLine>)=FrozenSheet(owner,UUID.randomUUID().toString(),lines.toList()).takeIf{it.valid()}}
}
@Serializable internal data class SheetPayload(val items:List<SheetLine>,val recoverOnly:Boolean)
@Serializable internal data class SheetFiling(val id:String,val cartId:String,val createdAt:String)
@Serializable internal data class SheetOutcome(val wishlistItemId:String,val productId:String,val variantId:String?,val status:String,val quantity:Double,
 val previousQuantity:Double?=null,val cartItemId:String?=null,val reason:String?=null,val details:JsonObject?=null){
 fun matches(line:SheetLine):Boolean{
    if(wishlistItemId!=line.wishlistItemId||productId!=line.productId||variantId!=line.variantId||!quantity.isFinite())return false
    return when(status){
        "added"->!cartItemId.isNullOrBlank()&&quantity==line.quantity
        "merged"->!cartItemId.isNullOrBlank()&&previousQuantity!=null&&pos(previousQuantity)&&BigDecimal.valueOf(previousQuantity).add(BigDecimal.valueOf(line.quantity)).compareTo(BigDecimal.valueOf(quantity))==0
        "rejected"->cartItemId==null&&quantity==line.quantity&&!reason.isNullOrBlank()
        else->false
    }
 }
}
@Serializable internal data class SheetReply(val success:Boolean,val replayed:Boolean,val filingReceipt:SheetFiling,val results:List<SheetOutcome>,val cartProjection:String){
 fun matches(f:FrozenSheet,readOnly:Boolean)=success&&f.valid()&&filingReceipt.id.isNotBlank()&&filingReceipt.cartId.isNotBlank()&&filingReceipt.createdAt.isNotBlank()&&
   (!readOnly||replayed)&&cartProjection==(if(replayed)"not_read_on_replay"else"current_at_read")&&results.size==f.items.size&&results.zip(f.items).all{(r,line)->r.matches(line)}
}
internal interface WorksheetApi{
 @GET("api/wishlist")suspend fun source(@Query("itemId")id:String,@Query("buyingOptions")options:Int=1):Response<WorksheetSourceReply>
 @POST("api/cart/bulk")suspend fun submit(@Header("Idempotency-Key")key:String,@Body body:SheetPayload):Response<SheetReply>
}
