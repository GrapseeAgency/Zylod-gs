package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.profile.OwnerReply
import com.zylod.wholesale.ui.wishlist.*
import java.math.BigDecimal
import java.net.URLDecoder
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*

internal fun storeId(id:String?)=id!=null&&id.isNotBlank()&&id==id.trim()&&id.length<=190&&id.none{it.isISOControl()}
internal fun storeCanonical(path:String,id:String):Boolean {
 val prefix="/?page=seller-storefront&supplierId=";if(!storeId(id)||!path.startsWith(prefix))return false
 val v=path.removePrefix(prefix);return v.isNotBlank()&&v.none{it in "/?#&+="}&&runCatching{URLDecoder.decode(v,"UTF-8")==id}.getOrDefault(false)
}
@Serializable internal data class StorePointer(val id:String,val scope:String,val canonicalPath:String){
 fun valid()=scope=="owner_storefront"&&storeCanonical(canonicalPath,id)
}
@Serializable internal data class StoreContact(val accountContactPublished:Boolean,val privateInquiryAvailable:Boolean,val requiresBuyerAccount:Boolean,val canCurrentViewerInquire:Boolean)
@Serializable internal data class StoreCounts(val products:Int,val supplierReviews:Int)
@Serializable internal data class StoreStyle(val logoUrl:String?=null,val bannerUrl:String?=null,val customSections:String?=null,val showRatings:Boolean?=null)
@Serializable internal data class StoreWarehouse(val id:String,val name:String,val city:String?=null,val district:String?=null)
@Serializable internal data class StoreReview(val id:String,val rating:Double,val comment:String?=null,val createdAt:String)
@Serializable internal data class StoreTier(val minQty:Double,val maxQty:Double?,val pricePerUnit:Double)
@Serializable internal data class StoreOption(val stockQuantity:Double,val priceOverride:Double?)
@Serializable internal data class StoreImage(val imageUrl:String)
private fun exactPositive(n:Double?):Boolean= n!=null&&n.isFinite()&&n>0&&BigDecimal.valueOf(n).stripTrailingZeros().scale()<=2&&BigDecimal.valueOf(n).movePointRight(2)<=BigDecimal("9007199254740991")
@Serializable internal data class StoreListing(val id:String,val name:String,val supplierId:String?=null,val isActive:Boolean?=null,val isApproved:Boolean?=null,val sku:String?=null,val thumbnailUrl:String?=null,val images:List<StoreImage> = emptyList(),
 val unit:String?,val bundleSize:Double?,val currency:String?,val moq:Double?,val basePrice:Double?,val maxOrderQty:Double?,val stockQuantity:Double?,val priceTiers:List<StoreTier>?,val variants:List<StoreOption>?){
 fun owned(id:String)=storeId(this.id)&&name.isNotBlank()&&supplierId==id&&isActive==true&&isApproved==true
 fun tile(shop:String):ShelfProduct{
   val basis=unit?.takeIf{it.isNotBlank()&&(bundleSize==null||bundleSize==1.0||bundleSize>1&&bundleSize.isFinite())}
   val purchasing=basis?.let{if((bundleSize?:1.0)>1)"bundle ("+BigDecimal.valueOf(bundleSize!!).stripTrailingZeros().toPlainString()+" "+it+")"else it};val qty=moq?.takeIf(::exactPositive)
   val tiers=priceTiers;val opts=variants;val stock=stockQuantity
   val quote=if(qty==null||purchasing==null||currency!="BDT"||tiers==null||opts==null||stock==null||!stock.isFinite()||stock<qty||qty>10000.0||maxOrderQty?.let{!it.isFinite()||qty>it}==true||
     tiers.any{!it.minQty.isFinite()||it.maxQty?.let{n->!n.isFinite()}==true||!it.pricePerUnit.isFinite()})null else{
     val current=tiers.firstOrNull{qty>=it.minQty&&(it.maxQty==null||qty<=it.maxQty)}?.pricePerUnit?:basePrice
     val prices=if(opts.isEmpty())listOf(current)else opts.filter{it.stockQuantity.isFinite()&&it.stockQuantity>=qty}.map{it.priceOverride?:current}
     if(prices.isEmpty()||!prices.all(::exactPositive))null else MinimumQuote("BDT",prices.filterNotNull().min(),prices.filterNotNull().max(),qty,purchasing)
   }
   return ShelfProduct(id,"published",name,sku,thumbnailUrl?.takeIf(String::isNotBlank)?:images.firstOrNull()?.imageUrl,ShelfSupplier(supplierId,shop),currency,qty,unit,bundleSize,purchasing,opts?.isNotEmpty(),quote,if(quote==null)"unavailable"else"current_at_minimum")
 }
}
@Serializable internal data class PublicStore(val id:String,val scope:String,val canonicalPath:String,val companyName:String,val verificationStatus:String?=null,val memberSince:String?=null,val ratingAvg:Double,val ratingCount:Int,
 val publicContact:StoreContact,val counts:StoreCounts,val storeCustomization:StoreStyle?=null,val products:List<StoreListing>,val featuredProducts:List<StoreListing>,val featuredReadable:Boolean,
 val warehouses:List<StoreWarehouse>,val reviews:List<StoreReview>){
 fun valid(expected:String)=id==expected&&scope=="public_storefront"&&storeCanonical(canonicalPath,id)&&companyName.isNotBlank()&&
   !publicContact.accountContactPublished&&publicContact.requiresBuyerAccount&&(!publicContact.canCurrentViewerInquire||publicContact.privateInquiryAvailable)&&
   ratingCount>=0&&ratingAvg in 0.0..5.0&&counts.products>=products.size&&counts.supplierReviews>=reviews.size&&products.size<=24&&products.distinctBy{it.id}.size==products.size&&products.all{it.owned(id)}&&
   featuredProducts.size<=8&&featuredProducts.distinctBy{it.id}.size==featuredProducts.size&&featuredProducts.all{storeId(it.id)&&it.name.isNotBlank()&&(it.supplierId==null||it.owned(id))}&&
   warehouses.all{storeId(it.id)&&it.name.isNotBlank()}&&reviews.all{storeId(it.id)&&it.rating in 1.0..5.0&&it.createdAt.isNotBlank()}
 fun bio():String?=runCatching{Json.parseToJsonElement(storeCustomization?.customSections?:return null).jsonObject["aboutBio"]?.jsonPrimitive?.takeIf{it.isString}?.contentOrNull?.trim()?.takeIf(String::isNotBlank)}.getOrNull()
}
@Serializable internal data class ShopReviewPage(val total:Int,val average:Double?,val items:List<StoreReview>,val nextCursor:String?=null){
 fun valid()=total>=items.size&&items.size<=20&&items.distinctBy{it.id}.size==items.size&&(total==0&&average==null||total>0&&average!=null&&average in 1.0..5.0)&&items.all{storeId(it.id)&&it.rating in 1.0..5.0&&it.createdAt.isNotBlank()}
}
internal interface PublicStoreApi{
 @GET("api/suppliers/{id}/review-window") suspend fun reviews(@Path("id")id:String,@Query("after")after:String?=null):Response<OwnerReply<ShopReviewPage>>
 @GET("api/supplier/storefront") suspend fun ownerPointer():Response<OwnerReply<StorePointer>>
 @GET("api/supplier/storefront") suspend fun selected(@Query("supplierId")id:String):Response<OwnerReply<PublicStore>>
}

/** Present featured products first without leaving a half-empty row or showing one listing twice. */
internal fun storeDisplayProducts(shop:PublicStore):List<StoreListing> = ((if(shop.featuredReadable)shop.featuredProducts else emptyList())+shop.products).filter{it.owned(shop.id)}.distinctBy{it.id}
