package com.zylod.wholesale.ui.search

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.net.URLEncoder
import java.util.UUID
import java.math.BigDecimal

internal val searchKinds=listOf("text","voice","image","qr","barcode")
internal val historyKinds=setOf("search","viewed")
@Serializable internal data class HistoryMeta(val ownerId:String,val scope:String,val retentionLimit:Int,val totalMatching:Int,val next:String?=null,val publicSearchPublished:Boolean?=null,val window:ViewCalendar?=null){
 fun valid(o:String,k:String,count:Int)=o.isNotBlank()&&ownerId==o&&scope==(if(k=="search")"private_account_searches"else"private_account_views")&&retentionLimit>0&&
    totalMatching>=count&&(next==null||count>0&&next.isNotBlank())&&(k!="search"||publicSearchPublished==false)
}
@Serializable internal data class RecordedQuery(val id:String,val userId:String,val query:String,val searchType:String,val createdAt:String,val filters:String?=null,
 val resultCountEvidence:String,val selectedItemId:String?=null,val selectedItemType:String?=null){
 fun valid(owner:String,type:String?,one:String?)=owner==userId&&id.isNotBlank()&&(one==null||id==one)&&query.isNotBlank()&&searchType in searchKinds&&(type==null||searchType==type)&&createdAt.isNotBlank()&&resultCountEvidence=="not_independently_verified"
}
internal fun encodedHistory(s:String)=URLEncoder.encode(s,"UTF-8").replace("+","%20")
/** Reject unknown/invalid private context rather than silently running a different search. */
internal fun replayParameters(raw:String?,term:String):String?{
 if(term.isBlank()||term.length>200||term.any(Char::isISOControl))return null
 val f=if(raw.isNullOrBlank())emptyMap()else runCatching{Json.parseToJsonElement(raw).jsonObject.mapValues{(_,v)->v.jsonPrimitive.takeIf{it.isString}!!.content}}.getOrNull()?:return null
 if(f.keys.any{it !in setOf("category","minPrice","maxPrice","moq","sortBy","sortOrder")})return null
 val copied=f.filterValues{it.isNotEmpty()}
 if(copied.any{(k,v)->v.length>180||v.any(Char::isISOControl)||when(k){
     "category"->v.isBlank(); "minPrice","maxPrice","moq"->!v.matches(Regex("[0-9]+(?:[.][0-9]+)?"))||runCatching{val n=BigDecimal(v);n>BigDecimal("9007199254740991")||BigDecimal.valueOf(n.toDouble()).compareTo(n)!=0||k=="moq"&&n.signum()<=0}.getOrDefault(true)
     "sortBy"->v !in setOf("basePrice","ratingAvg","createdAt","soldCount","name");"sortOrder"->v !in setOf("asc","desc");else->true}})return null
 if(copied["minPrice"]!=null&&copied["maxPrice"]!=null&&BigDecimal(copied.getValue("minPrice"))>BigDecimal(copied.getValue("maxPrice")))return null
 return (listOf("search" to term)+copied.entries.map{it.key to it.value}).joinToString("&"){(k,v)->k+"="+encodedHistory(v)}
}
@Serializable internal data class ViewTerms(val available:Boolean,val min:Double?,val max:Double?){
 fun valid()=if(available)min!=null&&max!=null&&min.isFinite()&&max.isFinite()&&min>0&&max>=min else min==null&&max==null
}
@Serializable internal data class ViewedSupplier(val id:String,val companyName:String)
@Serializable internal data class ViewedProduct(val id:String,val name:String,val currency:String,val unit:String,val bundleSize:Double?,val moq:Double,val isActive:Boolean,
 val stockQuantity:Double,val thumbnailUrl:String?,val requiresVariant:Boolean,val supplier:ViewedSupplier,val purchaseTerms:ViewTerms?){
 fun valid()=id.isNotBlank()&&name.isNotBlank()&&isActive&&(purchaseTerms==null||purchaseTerms.valid()&&(!purchaseTerms.available||currency=="BDT"&&unit.isNotBlank()&&(bundleSize==null||bundleSize>=1)&&moq.isFinite()&&moq>0&&stockQuantity>=moq))
}
internal val viewPeriods=setOf("all","today","yesterday","this_week")
@Serializable internal data class ViewCalendar(val period:String,val timezone:String,val weekStartsOn:String,val anchorDay:String?,val fromInclusive:String?,val toExclusive:String?){
 fun valid(want:String,anchor:String?):Boolean=runCatching{
    if(period!=want||period !in viewPeriods||timezone!="Asia/Dhaka"||weekStartsOn!="sunday")return false
    if(period=="all")return anchor==null&&anchorDay==null&&fromInclusive==null&&toExclusive==null
    val label=anchorDay?:return false;if(!Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(label)||anchor!=null&&anchor!=label)return false
    val utc=java.util.TimeZone.getTimeZone("UTC");val date=java.text.SimpleDateFormat("yyyy-MM-dd",java.util.Locale.US).apply{timeZone=utc;isLenient=false}
    val day=date.parse(label)?:return false;if(date.format(day)!=label)return false
    val weekday=java.util.Calendar.getInstance(utc,java.util.Locale.US).apply{time=day}.get(java.util.Calendar.DAY_OF_WEEK)-java.util.Calendar.SUNDAY
    val start=day.time-6*3_600_000L;val dur=86_400_000L;val from=start-when(period){"yesterday"->dur;"this_week"->weekday*dur;else->0L}
    val to=start+if(period=="yesterday")0 else dur
    val iso=java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",java.util.Locale.US).apply{timeZone=utc}
    iso.format(java.util.Date(from))==fromInclusive&&iso.format(java.util.Date(to))==toExclusive
 }.getOrDefault(false)
}
@Serializable internal data class ViewedRecord(val id:String,val viewedAt:String,val product:ViewedProduct,val savedMembershipId:String?=null){
 fun valid(one:String?)=id.isNotBlank()&&(one==null||id==one)&&viewedAt.isNotBlank()&&product.valid()
}
@Serializable internal data class HistoryWindow<T>(val success:Boolean,val data:List<T>,val meta:HistoryMeta)
@Serializable internal data class ClearReview(val ownerId:String,val kind:String,val scope:String,val itemId:String?,val recordCount:Int,val canClear:Boolean,val reviewKey:String,val publicRecordChanged:Boolean,val scopeDescription:String){
 fun valid(o:String,k:String,id:String?)=o==ownerId&&o.isNotBlank()&&kind==k&&kind in historyKinds&&itemId==id&&scope==(if(id==null)"all"else"one")&&!publicRecordChanged&&scopeDescription=="private_account_only"&&recordCount>=0&&
    (id==null||id.isNotBlank()&&recordCount<=1)&&canClear==(recordCount>0)&&reviewKey.matches(Regex("[a-f0-9]{64}"))
}
@Serializable internal data class ClearInput(val ownerId:String,val kind:String,val scope:String,val itemId:String?,val reviewKey:String)
@Serializable internal data class FrozenClear(val input:ClearInput,val count:Int,val key:String){
 fun valid()=input.ownerId.isNotBlank()&&input.kind in historyKinds&&input.scope==(if(input.itemId==null)"all"else"one")&&count>0&&(input.itemId==null||input.itemId.isNotBlank()&&count==1)&&input.reviewKey.matches(Regex("[a-f0-9]{64}"))&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))
 fun matches(r:HistoryClearOriginal)=valid()&&r.ownerId==input.ownerId&&r.kind==input.kind&&r.scope==input.scope&&r.itemId==input.itemId&&r.reviewKey==input.reviewKey&&r.removedCount==count&&r.filedAt.isNotBlank()&&r.source=="private_history_removal"&&!r.otherAccountsChanged&&!r.publicRecordChanged
 companion object{fun from(v:ClearReview)=if(v.valid(v.ownerId,v.kind,v.itemId)&&v.canClear)FrozenClear(ClearInput(v.ownerId,v.kind,v.scope,v.itemId,v.reviewKey),v.recordCount,UUID.randomUUID().toString()).takeIf{it.valid()}else null}
}
@Serializable internal data class HistoryClearOriginal(val ownerId:String,val kind:String,val scope:String,val itemId:String?,val reviewKey:String,val removedCount:Int,val filedAt:String,val source:String,val otherAccountsChanged:Boolean,val publicRecordChanged:Boolean)
@Serializable internal data class PublicCategory(val id:String,val name:String,val slug:String)
@Serializable internal data class PublicHistoryDiscovery(val source:String,val items:List<PublicCategory>)
@Serializable internal data class PublicDiscoveryReply(val success:Boolean,val data:List<JsonElement>,val trendStatus:String,val discovery:PublicHistoryDiscovery,val publicQueryPublished:Boolean){
 fun valid()=success&&!publicQueryPublished&&data.isEmpty()&&trendStatus=="no_approved_public_source"&&discovery.source=="published_catalog_categories"&&discovery.items.all{it.id.isNotBlank()&&it.name.isNotBlank()&&it.slug.isNotBlank()}
}
internal interface PrivateHistoryApi{
 @GET("api/search/history")suspend fun searches(@Query("limit")limit:Int?,@Query("after")after:String?=null,@Query("itemId")id:String?=null,@Query("type")type:String?=null):Response<HistoryWindow<RecordedQuery>>
 @GET("api/products/recently-viewed")suspend fun views(@Query("limit")limit:Int?,@Query("after")after:String?=null,@Query("itemId")id:String?=null,@Query("period")period:String?=null,@Query("anchorDay")anchor:String?=null):Response<HistoryWindow<ViewedRecord>>
 @GET("api/buyer/history-review")suspend fun preview(@Query("kind")kind:String,@Query("scope")scope:String,@Query("itemId")id:String?):Response<OwnerReply<ClearReview>>
 @GET("api/buyer/history-review")suspend fun original(@Query("kind")kind:String,@Query("scope")scope:String,@Query("itemId")id:String?,@Header("Idempotency-Key")key:String):Response<OwnerReply<HistoryClearOriginal>>
 @POST("api/buyer/history-review")suspend fun clear(@Header("Idempotency-Key")key:String,@Body intent:ClearInput):Response<OwnerReply<HistoryClearOriginal>>
 @GET("api/search/popular")suspend fun discover(@Query("limit")limit:Int=20):Response<PublicDiscoveryReply>
}
