package com.zylod.wholesale.ui.wishlist

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.net.URI
import java.security.MessageDigest
import java.util.UUID

internal const val emulatorPartnerOrigin="http://10.0.2.2:3000"
/** The Gradle designQaLoopbackOnly endpoint is the emulator's host alias, not Android's own localhost.
 * A normal debug build with any other candidate is NOT eligible for this scheme. */
internal fun partnerFixtureEnabled(debug:Boolean,bases:List<String>)=debug&&bases==listOf(emulatorPartnerOrigin)
private fun idOk(s:String?)=s!=null&&s.isNotBlank()&&s.length<=190
internal fun partnerToken(s:String?)=s!=null&&s.matches(Regex("[A-Za-z0-9_-]{43}"))
internal fun shareableOrigin(raw:String?,qa:Boolean=false):String?=runCatching{
 if(raw==null)return null
 val u=URI(raw);if(u.rawUserInfo!=null||u.rawQuery!=null||u.rawFragment!=null||u.rawPath.orEmpty() !in setOf("","/"))return null
 if(u.scheme=="https"&&u.host in setOf("zylod.com","www.zylod.com")&&u.port in setOf(-1,443))"https://"+u.host
 else if(qa&&u.scheme=="http"&&u.host=="10.0.2.2"&&u.port==3000)emulatorPartnerOrigin else null
}.getOrNull()
internal fun partnerUrl(origin:String,token:String,qa:Boolean)=shareableOrigin(origin,qa)?.takeIf{partnerToken(token)}?.let{it+"/?page=shared-wishlist-detail#partner="+token}
/** Public product media only. Never send invitation fragments, credentials, query strings or a redirect to another host. */
internal fun partnerMediaUrl(origin:String,raw:String?,qa:Boolean=false):String?=runCatching{
 val root=shareableOrigin(origin,qa)?:return null;val u=URI(raw?:return null)
 val path=u.rawPath?:return null;val parts=path.split('/').drop(1)
 if(u.rawFragment!=null||u.rawQuery!=null||u.rawUserInfo!=null||u.rawAuthority!=null&&(shareableOrigin(u.scheme+"://"+u.rawAuthority,qa)!=root)||
    !path.startsWith("/")||parts.any{it.isBlank()||it=="."||it==".."||!it.matches(Regex("[A-Za-z0-9._-]+"))}||
    !(path.startsWith("/images/products/")||path.startsWith("/uploads/products/")))return null
 root+path
}.getOrNull()
internal class PartnerInvitation private constructor(val origin:String,val secret:String){
 override fun toString()="PartnerInvitation(redacted)"
 companion object{fun parse(raw:String,localFixture:Boolean=false):PartnerInvitation?=runCatching{
    val u=URI(raw);val f=u.rawFragment?:return null;if(!f.startsWith("partner="))return null;val token=f.removePrefix("partner=");if(!partnerToken(token))return null
    if(localFixture&&u.scheme=="zylod"&&u.rawAuthority=="shared-wishlist-detail"&&u.rawPath.isNullOrEmpty()&&u.rawQuery==null)return PartnerInvitation(emulatorPartnerOrigin,token)
    if(u.rawQuery!="page=shared-wishlist-detail"||u.rawPath.orEmpty() !in setOf("","/"))return null
    shareableOrigin(u.scheme+"://"+u.rawAuthority,localFixture)?.let{PartnerInvitation(it,token)}
 }.getOrNull()}
}
/** Store no bearer token in navigation, preferences, logs, receipt metadata or saved instance state. */
internal object OneTimePartnerLinks{
 private val entries=linkedMapOf<String,Pair<Long,PartnerInvitation>>()
 @Synchronized fun put(link:PartnerInvitation):String{
    val now=System.nanoTime();entries.entries.removeAll{now-it.value.first>600_000_000_000L}
    while(entries.size>=8)entries.remove(entries.keys.first());val id=UUID.randomUUID().toString();entries[id]=now to link;return id
 }
 @Synchronized fun take(id:String?):PartnerInvitation?{if(id==null)return null;val v=entries.remove(id)?:return null;return v.second.takeIf{System.nanoTime()-v.first<=600_000_000_000L}}
}
internal data class SheetDecision(val owner:String,val action:String,val source:String?=null,val collection:String?=null,val members:List<String> = emptyList(),val days:Int=7,val prices:Boolean=false,val sheetId:String?=null){
 fun intent():JsonObject?{
   if(!idOk(owner)||action !in setOf("issue","revoke"))return null
   if(action=="revoke"&&!idOk(sheetId)||action=="issue"&&(source !in setOf("wishlist","collection")||if(source=="collection")!idOk(collection)else collection!=null))return null
   if(action=="issue"&&(days !in setOf(1,7,30)||members.size !in 1..100||members.any{!idOk(it)}||members.distinct().size!=members.size))return null
   return buildJsonObject{put("ownerId",owner);put("action",action);if(action=="revoke")put("sheetId",sheetId)else{put("source",source);put("collectionId",collection?.let(::JsonPrimitive)?:JsonNull)
       put("rowIds",JsonArray(members.sorted().map(::JsonPrimitive)));put("days",days);put("showPrices",prices)}}
 }
}
private val statuses=setOf("active","revoked","expired","source_unavailable","unavailable")
@Serializable internal data class PartnerGrant(val id:String,val source:String,val collectionId:String?,val createdAt:String,val expiresAt:String,val revokedAt:String?,val memberCountAtIssue:Int,val showPrices:Boolean,val audience:String,val status:String,val readOnly:Boolean){
 fun valid()=idOk(id)&&source in setOf("wishlist","collection")&&(source=="collection")==idOk(collectionId)&&readOnly&&audience=="anyone_with_link"&&status in statuses&&createdAt.isNotBlank()&&expiresAt.isNotBlank()&&memberCountAtIssue in 1..100&&(status!="revoked"||!revokedAt.isNullOrBlank())
}
@Serializable internal data class PartnerGrants(val ownerId:String,val rows:List<PartnerGrant>,val next:String?){
 fun valid(o:String,id:String?=null)=ownerId==o&&idOk(o)&&rows.all{it.valid()}&&rows.distinctBy{it.id}.size==rows.size&&(next==null||rows.isNotEmpty()&&next.isNotBlank())&&(id==null||rows.singleOrNull()?.id==id&&next==null)
}
@Serializable internal data class SheetPreviewRow(val id:String,val productId:String,val name:String,val unit:String?,val moq:Double?,val minimumQuote:MinimumQuote?){
 fun valid(prices:Boolean)=idOk(id)&&idOk(productId)&&name.isNotBlank()&&(minimumQuote==null||prices&&minimumQuote.valid()&&minimumQuote.quantity==moq&&minimumQuote.unit==unit)
}
@Serializable internal data class SheetPreview(val ownerId:String,val action:String,val reviewKey:String,val linkIssued:Boolean,val source:String?=null,val collectionId:String?=null,val days:Int?=null,val showPrices:Boolean?=null,val rows:List<SheetPreviewRow> = emptyList(),val audience:String?=null,val privateNotesShared:Boolean?=null,val readOnly:Boolean?=null,val sheet:PartnerGrant?=null){
 fun valid(i:SheetDecision)=i.intent()!=null&&ownerId==i.owner&&action==i.action&&!linkIssued&&reviewKey.matches(Regex("[a-f0-9]{64}"))&&if(action=="revoke")sheet?.let{it.valid()&&it.id==i.sheetId&&it.status=="active"}==true else source==i.source&&collectionId==i.collection&&days==i.days&&showPrices==i.prices&&readOnly==true&&privateNotesShared==false&&audience=="anyone_with_link"&&rows.map{it.id}.sorted()==i.members.sorted()&&rows.all{it.valid(i.prices)}
}
@Serializable internal data class FrozenSheetGrant(val owner:String,val action:String,val selectedSheet:String?,val digest:String,val key:String){
 fun valid()=idOk(owner)&&action in setOf("issue","revoke")&&(action=="revoke")==idOk(selectedSheet)&&digest.matches(Regex("[a-f0-9]{64}"))&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))
 fun matches(r:SheetGrantOriginal)=valid()&&owner==r.ownerId&&action==r.action&&digest==r.intentHash&&idOk(r.sheetId)&&(selectedSheet==null||r.sheetId==selectedSheet)&&r.readOnly&&!r.externalMessageSent&&r.filedAt.isNotBlank()&&r.expiresAt.isNotBlank()&&r.memberCountAtIssue in 1..100&&r.currentStatus in statuses&&if(r.action=="issue"&&r.currentStatus=="active")partnerToken(r.linkToken)else r.linkToken==null
 companion object{fun from(i:SheetDecision,p:SheetPreview):FrozenSheetGrant?{if(!p.valid(i))return null;val canonical=JsonArray(listOf(i.intent()!!,JsonPrimitive(p.reviewKey))).toString()
     val h=MessageDigest.getInstance("SHA-256").digest(canonical.toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
     return FrozenSheetGrant(i.owner,i.action,i.sheetId,h,UUID.randomUUID().toString())}}
}
@Serializable internal class SheetGrantOriginal(val ownerId:String,val sheetId:String,val action:String,val intentHash:String,val sourceAtFiling:String,val collectionIdAtFiling:String?,val memberCountAtIssue:Int,val showPricesAtIssue:Boolean,val expiresAt:String,val filedAt:String,val readOnly:Boolean,val externalMessageSent:Boolean,val currentStatus:String,val linkToken:String?){
 override fun toString()="SheetGrantOriginal(redacted)"
}
@Serializable internal class SelectedPartnerLink(val ownerId:String,val sheetId:String,val currentStatus:String,val expiresAt:String,val linkToken:String?,val readOnly:Boolean){
 fun valid(o:String,id:String)=o==ownerId&&id==sheetId&&readOnly&&expiresAt.isNotBlank()&&currentStatus in statuses&&if(currentStatus=="active")partnerToken(linkToken)else linkToken==null
 override fun toString()="SelectedPartnerLink(redacted)"
}
@Serializable internal data class GrantRequest(val intent:JsonObject,val reviewKey:String)
@Serializable internal class PublicSheetToken(val linkToken:String){override fun toString()="PublicSheetToken(redacted)"}
@Serializable internal data class PublicPartnerItem(val productId:String,val name:String,val image:String?,val moq:Double?,val purchasingUnit:String?,val requiresVariant:Boolean?,val minimumQuote:MinimumQuote?=null,val quoteState:String?=null){
 fun valid(prices:Boolean)=idOk(productId)&&name.isNotBlank()&&(minimumQuote==null||prices&&minimumQuote.valid()&&minimumQuote.unit==purchasingUnit&&minimumQuote.quantity==moq)&&(prices||quoteState==null)
}
@Serializable internal data class PublicPartnerCatalog(val audience:String,val readOnly:Boolean,val expiresAt:String,val showPrices:Boolean,val items:List<PublicPartnerItem>){
 fun valid()=audience=="anyone_with_link"&&readOnly&&expiresAt.isNotBlank()&&items.size<=100&&items.distinctBy{it.productId}.size==items.size&&items.all{it.valid(showPrices)}
}
internal interface GrantApi{
 @GET("api/buyer/partner-sheets")suspend fun list(@Query("limit")limit:Int?,@Query("after")after:String?=null,@Query("id")id:String?=null):Response<OwnerReply<PartnerGrants>>
 @POST("api/buyer/partner-sheets/preview")suspend fun preview(@Body intent:JsonObject):Response<OwnerReply<SheetPreview>>
 @POST("api/buyer/partner-sheets")suspend fun file(@Header("Idempotency-Key")key:String,@Body intent:GrantRequest):Response<OwnerReply<SheetGrantOriginal>>
 @GET("api/buyer/partner-sheets")suspend fun original(@Header("Idempotency-Key")key:String):Response<OwnerReply<SheetGrantOriginal>>
 @GET("api/buyer/partner-sheets/link")suspend fun selected(@Query("id")id:String):Response<OwnerReply<SelectedPartnerLink>>
}
internal interface PublicPartnerApi{@POST("api/partner-sheets/read")suspend fun read(@Body token:PublicSheetToken):Response<OwnerReply<PublicPartnerCatalog>>}
