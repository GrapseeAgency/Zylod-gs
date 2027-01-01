package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
import java.util.UUID

internal val moderationStates=listOf("approved","submitted","rejected","withdrawn","decision_unclassified","unrecorded","conflicting")
internal val listingStates=listOf("all","public","hidden")+moderationStates
@Serializable internal data class ManagedRow(val id:String,val name:String,val sku:String?,val categoryId:String,val unit:String,val bundleSize:Double?,val declaredBasePrice:Double,val currency:String,val moq:Double,val declaredStock:Double,val isActive:Boolean,val isApproved:Boolean,val catalogFlagsAllowPublic:Boolean,val moderation:String,val latestStaffDecision:String?,val latestStaffReason:String?,val lastDecisionAt:String?,val createdAt:String,val updatedAt:String){
 fun valid()=authorId(id)&&name.isNotBlank()&&authorId(categoryId)&&unit.isNotBlank()&&currency.isNotBlank()&&listOf(moq,declaredStock,declaredBasePrice).all{it.isFinite()}&&(bundleSize==null||bundleSize.isFinite())&&catalogFlagsAllowPublic==(isActive&&isApproved)&&moderation in moderationStates&&createdAt.isNotBlank()&&updatedAt.isNotBlank()
 // This is the seller's declared base, not a quotation for every option/tier.
 fun hasBDTBasis()=currency=="BDT"&&declaredBasePrice>0&&moq>0&&(bundleSize==null||bundleSize>=1)
}
@Serializable internal data class ManagedRows(val ownerId:String,val supplier:AuthorStore,val state:String,val query:String,val total:Int,val rows:List<ManagedRow>,val next:String?,val hardDeleteAvailable:Boolean){
 fun ok(owner:String,filter:String,search:String,exact:String?=null)=ownerId==owner&&supplier.valid()&&state==filter&&query==search.trim()&&!hardDeleteAvailable&&total>=rows.size&&rows.size<=50&&rows.all{it.valid()}&&rows.distinctBy{it.id}.size==rows.size&&(next==null||next.isNotBlank()&&rows.isNotEmpty())&&
    (exact==null||rows.size==1&&rows.single().id==exact&&next==null)&&rows.all{when(filter){"all"->true;"public"->it.catalogFlagsAllowPublic;"hidden"->!it.isActive;else->it.moderation==filter}}
}
@Serializable internal data class VisibleIntent(val productId:String,val targetActive:Boolean)
@Serializable internal data class VisibleReview(val ownerId:String,val supplier:AuthorStore,val productId:String,val current:ManagedRow,val targetActive:Boolean,val catalogFlagsAllowPublicAfter:Boolean,val historicalOrderLines:Int,val ordersCancelled:Boolean,val stockChanged:Boolean,val approvalChanged:Boolean,val hardDelete:Boolean,val reviewRevision:String){
 fun ok(owner:String,store:AuthorStore,row:ManagedRow,input:VisibleIntent)=owner==ownerId&&supplier==store&&supplier.valid()&&productId==row.id&&input.productId==productId&&current==row&&current.valid()&&targetActive==input.targetActive&&current.isActive!=targetActive&&catalogFlagsAllowPublicAfter==(targetActive&&row.isApproved)&&historicalOrderLines>=0&&!ordersCancelled&&!stockChanged&&!approvalChanged&&!hardDelete&&reviewRevision.matches(Regex("[a-f0-9]{64}"))
}
@Serializable internal data class VisibleFile(val productId:String,val targetActive:Boolean,val reviewRevision:String,val confirmListingVisibility:Boolean=true)
@Serializable internal data class VisibleOriginal(val ownerId:String,val productId:String,val supplierProfileId:String,val productName:String,val previousActive:Boolean,val recordedActive:Boolean,val catalogFlagsAllowedPublic:Boolean,val moderation:String,val historicalOrderLines:Int,val recordedAt:String,val ordersCancelled:Boolean,val stockChanged:Boolean,val hardDelete:Boolean)
@Serializable internal data class VisibleKey(val owner:String,val product:String,val store:String,val name:String,val from:Boolean,val to:Boolean,val eligible:Boolean,val phase:String,val oldLines:Int,val key:String){
 fun valid()=listOf(owner,store,product).all(::authorId)&&name.isNotBlank()&&from!=to&&(!eligible||to)&&phase in moderationStates&&oldLines>=0&&key.matches(Regex("[a-zA-Z0-9_-]{16,100}"))
 fun matches(r:VisibleOriginal)=valid()&&r.ownerId==owner&&r.productId==product&&r.supplierProfileId==store&&r.productName==name&&r.previousActive==from&&r.recordedActive==to&&r.catalogFlagsAllowedPublic==eligible&&r.moderation==phase&&r.historicalOrderLines==oldLines&&r.recordedAt.isNotBlank()&&!r.ordersCancelled&&!r.stockChanged&&!r.hardDelete
 companion object{fun from(v:VisibleReview)=VisibleKey(v.ownerId,v.productId,v.supplier.id,v.current.name,v.current.isActive,v.targetActive,v.catalogFlagsAllowPublicAfter,v.current.moderation,v.historicalOrderLines,UUID.randomUUID().toString())}
}
internal interface SellerListingsApi{
 @GET("api/supplier/listings")suspend fun rows(@Query("state")state:String="all",@Query("q")q:String?=null,@Query("limit")limit:Int=20,@Query("after")after:String?=null):Response<OwnerReply<ManagedRows>>
 @GET("api/supplier/listings")suspend fun exact(@Query("id")id:String):Response<OwnerReply<ManagedRows>>
 @POST("api/supplier/listings/visibility/review")suspend fun preview(@Body terms:VisibleIntent):Response<OwnerReply<VisibleReview>>
 @POST("api/supplier/listings/visibility/file")suspend fun file(@Header("Idempotency-Key")key:String,@Body terms:VisibleFile):Response<OwnerReply<VisibleOriginal>>
 @GET("api/supplier/listings/visibility/receipt")suspend fun original(@Header("Idempotency-Key")key:String):Response<OwnerReply<VisibleOriginal>>
}
