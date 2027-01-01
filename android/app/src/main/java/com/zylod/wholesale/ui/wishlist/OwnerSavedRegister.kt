package com.zylod.wholesale.ui.wishlist

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
import java.math.BigDecimal
import java.math.RoundingMode
import java.util.UUID

internal val shelfKinds=setOf("wishlist","products","later","categories")
private fun positive(n:Double?)=n!=null && n.isFinite()&&n>0
@Serializable internal data class MinimumQuote(val currency:String,val low:Double,val high:Double,val quantity:Double,val unit:String){
 fun valid()=currency=="BDT" && low.isFinite()&&low>=0&&high.isFinite()&&high>=low&&positive(quantity)&&unit.isNotBlank()
}
@Serializable internal data class SavedLineQuote(val currency:String,val unitPrice:Double,val quantity:Double,val goods:Double,val purchasingUnit:String){
 fun valid()=currency=="BDT"&&purchasingUnit.isNotBlank()&&positive(quantity)&&unitPrice.isFinite()&&unitPrice>=0&&goods.isFinite()&&goods>=0&&
        BigDecimal.valueOf(unitPrice).multiply(BigDecimal.valueOf(quantity)).setScale(2,RoundingMode.HALF_UP).compareTo(BigDecimal.valueOf(goods))==0
}
@Serializable internal data class ShelfSupplier(val id:String?=null,val companyName:String?=null)
@Serializable internal data class ShelfProduct(val productId:String,val publication:String,val name:String?,val sku:String?,val image:String?,
    val supplier:ShelfSupplier?,val listedCurrency:String?,val moq:Double?,val unit:String?,val bundleSize:Double?,val purchasingUnit:String?,
    val requiresVariant:Boolean?,val minimumQuote:MinimumQuote?,val quoteState:String,val category:SavedProductCategory?=null){
 fun valid():Boolean{
    if(productId.isBlank()||category!=null&&(category.id.isBlank()||category.name.isBlank()||publication!="published"))return false
    if(publication in setOf("retired","not_approved"))return name==null&&sku==null&&image==null&&supplier==null&&listedCurrency==null&&moq==null&&purchasingUnit==null&&minimumQuote==null&&quoteState==publication
    if(publication!="published"||name.isNullOrBlank()||quoteState.isBlank())return false
    val q=minimumQuote?:return quoteState!="current_at_minimum"
    return q.valid() && quoteState=="current_at_minimum" && listedCurrency=="BDT"&&q.quantity==moq && q.unit==purchasingUnit
 }
}
@Serializable internal data class SavedProductCategory(val id:String,val name:String)
@Serializable internal data class ShelfCategory(val id:String,val active:Boolean,val name:String?,val icon:String?)
@Serializable internal data class ShelfRow(val id:String,val savedAt:String,val source:String,val product:ShelfProduct?=null,val category:ShelfCategory?=null,
 val notifyOnNew:Boolean?=null,val storedVariantId:String?=null,val quantity:Double?=null,val selection:String?=null,val note:String?=null,
 val recordedOrigin:String?=null,val selectedVariantSku:String?=null,val selectedVariantName:String?=null,val selectedVariantValue:String?=null,
 val savedQuote:SavedLineQuote?=null,val moveReviewAvailable:Boolean?=null,val moveBlocker:String?=null,val removalReview:String?=null,val notifyRevision:Int?=null){
 val entity get()=product?.productId?:category?.id
 fun valid(kind:String,expected:String?=null):Boolean{
    if(id.isBlank()||savedAt.isBlank()||expected!=null&&(id!=expected||removalReview?.matches(Regex("[a-f0-9]{64}"))!=true))return false
    return when(kind){
        "categories"->source=="explicit_category_follow" && product==null && category!=null && category.id.isNotBlank() && (if(category.active)!category.name.isNullOrBlank() else category.name==null&&category.icon==null) && notifyOnNew!=null
        "wishlist","products"->source=="explicit_product_save"&&product?.valid()==true && category==null&&selection=="listing_only"&&storedVariantId==null&&quantity==null&&savedQuote==null
        "later"->source=="saved_for_later"&&category==null&&product?.valid()==true&&quantity?.isFinite()==true && moveReviewAvailable==(savedQuote!=null) && (savedQuote==null||
            savedQuote.valid()&&savedQuote.quantity==quantity&&product.publication=="published"&&product.listedCurrency=="BDT"&&savedQuote.purchasingUnit==product.purchasingUnit&&
            (product.requiresVariant!=true||!storedVariantId.isNullOrBlank()))
        else->false
    }
 }
}
@Serializable internal data class SavedShelfPage(val ownerId:String,val kind:String,val rows:List<ShelfRow>,val totalMatching:Int,val next:String?,val automaticCartAdd:Boolean,val orderCreated:Boolean,val query:String="",val categoryId:String?=null){
 fun valid(owner:String,scope:String,term:String="",category:String?=null)=owner.isNotBlank()&&ownerId==owner&&kind==scope&&query==term&&categoryId==category&&(category==null||rows.all{it.product?.category?.id==category})&&scope in shelfKinds&&!automaticCartAdd&&!orderCreated&&totalMatching>=0&&totalMatching>=rows.size&&
     rows.size<=50&&rows.distinctBy{it.id}.size==rows.size&&rows.all{it.valid(kind)}&&(next==null||next.isNotBlank()&&next.length<=1200&&rows.isNotEmpty())
}
@Serializable internal data class SavedShelfDetail(val ownerId:String,val kind:String,val row:ShelfRow,val automaticCartAdd:Boolean,val orderCreated:Boolean){
 fun valid(owner:String,scope:String,id:String)=ownerId==owner&&scope==kind&&!orderCreated&&!automaticCartAdd&&row.valid(scope,id)
}
@Serializable internal data class ShelfRemoval(val ownerId:String,val kind:String,val itemId:String,val review:String)
@Serializable internal data class RemovedSavedRecord(val ownerId:String,val kind:String,val itemId:String,val entityId:String,val review:String,val source:String,val removedAt:String,val cartChanged:Boolean,val orderCreated:Boolean)
@Serializable internal data class FrozenShelfRemoval(val request:ShelfRemoval,val entity:String,val key:String){
 fun valid()=request.ownerId.isNotBlank()&&request.kind in shelfKinds&&request.itemId.isNotBlank()&&entity.isNotBlank()&&request.review.matches(Regex("[a-f0-9]{64}"))&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))
 fun matches(r:RemovedSavedRecord)=valid()&&r.ownerId==request.ownerId&&r.kind==request.kind&&r.itemId==request.itemId&&r.entityId==entity&&r.review==request.review&&r.source=="buyer_saved_record_removed"&&!r.cartChanged&&!r.orderCreated&&r.removedAt.isNotBlank()
 companion object{fun from(d:SavedShelfDetail):FrozenShelfRemoval?{
    if(!d.valid(d.ownerId,d.kind,d.row.id))return null
    return FrozenShelfRemoval(ShelfRemoval(d.ownerId,d.kind,d.row.id,d.row.removalReview?:return null),d.row.entity?:return null,UUID.randomUUID().toString()).takeIf{it.valid()}
 }}
}
@Serializable internal data class FollowedShop(val relationshipId:String,val id:String,val name:String,val available:Boolean,val verified:Boolean,val city:String,val district:String,val followedAt:String,val published:Int?,val rating:Double?,val reviews:Int?,val orderCount:Int)
@Serializable internal data class FollowedPage(val total:Int,val nextCursor:String?,val items:List<FollowedShop>){
 fun valid()=total>=items.size&&items.distinctBy{it.relationshipId}.size==items.size&&items.all{it.relationshipId.isNotBlank()&&it.id.isNotBlank()&&it.name.isNotBlank()&&it.followedAt.isNotBlank()&&it.orderCount>=0&&
      (if(it.available)it.published!=null&&it.published>=0&&it.reviews!=null&&it.reviews>=0&&(it.rating==null||it.rating in 0.0..5.0) else !it.verified&&it.published==null&&it.rating==null&&it.reviews==null)}&&(nextCursor==null || items.isNotEmpty()&&nextCursor.isNotBlank())
}
@Serializable internal data class ShelfFacet(val categoryId:String,val name:String,val savedCount:Int)
@Serializable internal data class ShelfFacets(val ownerId:String,val kind:String,val view:String,val query:String,val rows:List<ShelfFacet>,val totalMatching:Int,val next:String?){
 fun valid(o:String,k:String,q:String)=o.isNotBlank()&&ownerId==o&&kind==k&&query==q&&view=="category_facets"&&totalMatching>=rows.size&&
    rows.distinctBy{it.categoryId}.size==rows.size&&rows.all{it.categoryId.isNotBlank()&&it.name.isNotBlank()&&it.savedCount>0}&&(next==null||rows.isNotEmpty()&&next.isNotBlank())
}
internal interface SavedShelfApi:ShelfNoticeApi{
 @GET("api/buyer/saved-register")suspend fun facets(@Query("kind")kind:String,@Query("q")q:String?,@Query("after")after:String?,@Query("view")view:String="category_facets",@Query("limit")limit:Int=12):Response<OwnerReply<ShelfFacets>>
 @GET("api/buyer/saved-register")suspend fun list(@Query("kind")kind:String,@Query("limit")limit:Int=20,@Query("after")after:String?=null,@Query("q")q:String?=null,@Query("categoryId")category:String?=null):Response<OwnerReply<SavedShelfPage>>
 @GET("api/buyer/saved-register")suspend fun one(@Query("kind")kind:String,@Query("itemId")id:String):Response<OwnerReply<SavedShelfDetail>>
 @POST("api/buyer/saved-register/remove")suspend fun remove(@Header("Idempotency-Key")key:String,@Body reviewed:ShelfRemoval):Response<OwnerReply<RemovedSavedRecord>>
 @GET("api/buyer/saved-register/remove")suspend fun original(@Query("kind")kind:String,@Query("itemId")id:String,@Header("Idempotency-Key")key:String):Response<OwnerReply<RemovedSavedRecord>>
 @GET("api/buyer/favorite-suppliers/window")suspend fun suppliers(@Query("sort")sort:String="recent",@Query("q")q:String?=null,@Query("after")after:String?=null):Response<OwnerReply<FollowedPage>>
}
