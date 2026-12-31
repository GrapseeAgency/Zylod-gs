package com.zylod.wholesale.ui.account

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.security.MessageDigest

internal val contactProviders=listOf("google","facebook","whatsapp","instagram")
@Serializable internal data class ContactBasis(val revision:Int,val snapshot:String){
 fun valid()=revision in 0 until Int.MAX_VALUE&&snapshot.matches(Regex("[0-9a-f]{64}"))
}
@Serializable internal data class ContactRef(val id:String?,val provider:String,val handle:String,val linkedAt:String?,val removable:Boolean)
@Serializable internal data class HandleEffects(val selfDeclaredContactOnly:Boolean,val providerIdentityVerified:Boolean,val providerSignInLinked:Boolean,val providerDisconnectAvailable:Boolean,val alternateLoginProven:Boolean,val publicContactPublication:Boolean){
 fun safe()=selfDeclaredContactOnly&&!providerIdentityVerified&&!providerSignInLinked&&!providerDisconnectAvailable&&!alternateLoginProven&&!publicContactPublication
}
@Serializable internal data class ContactRefs(val ownerId:String,val basis:ContactBasis,val accounts:List<ContactRef>,val storageReadable:Boolean,val unreadableEntryCount:Int,val remainingCapacity:Int,val effects:HandleEffects){
 fun valid(who:String)=ownerId==who&&who.isNotBlank()&&basis.valid()&&effects.safe()&&unreadableEntryCount>=0&&remainingCapacity in 0..5&&(!storageReadable&&remainingCapacity==0||storageReadable)&&accounts.all{r->r.provider.isNotBlank()&&r.handle.isNotBlank()&&(!r.removable||!r.id.isNullOrBlank()&&accounts.count{it.id==r.id}==1)}
 fun canAdd(provider:String,raw:String)=storageReadable&&remainingCapacity>0&&provider in contactProviders&&raw==raw.trim()&&raw.isNotBlank()&&raw.length<=100&&raw.none{it.isISOControl()}&&accounts.none{it.provider==provider&&it.handle==raw}
 fun selected(id:String)=accounts.singleOrNull{it.id==id&&it.removable&&storageReadable}
}
internal fun contactDigest(key:String,value:String)=MessageDigest.getInstance("SHA-256").digest((key+":"+value).toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it)}
// Owner-scoped, encrypted recovery: retain no text, phone, email, handle or provider credential.
@Serializable internal data class PendingReference(val key:String,val ownerId:String,val expected:ContactBasis,val action:String,val provider:String,val entryId:String?=null,val digest:String?=null){
 fun valid()=key.length in 16..100&&ownerId.isNotBlank()&&expected.valid()&&provider.isNotBlank()&&when(action){"add"->provider in contactProviders&&entryId==null&&digest?.matches(Regex("[0-9a-f]{64}"))==true;"remove"->!entryId.isNullOrBlank()&&digest==null;else->false}
 fun body(exact:String?=null):JsonObject?{if(!valid()||action=="add"&&(exact==null||contactDigest(key,exact)!=digest))return null
  return buildJsonObject{put("ownerId",ownerId);put("expected",buildJsonObject{put("revision",expected.revision);put("snapshot",expected.snapshot)});put("acknowledgeContactOnly",true);put("action",action);if(action=="add"){put("provider",provider);put("handle",exact)}else put("entryId",entryId)}}
}
@Serializable internal data class ContactFiling(val id:String,val ownerId:String,val action:String,val entryId:String,val provider:String,val revision:Int,val filedAt:String,val source:String,val effects:HandleEffects){
 fun valid(p:PendingReference)=p.valid()&&id.isNotBlank()&&ownerId==p.ownerId&&action==p.action&&entryId.isNotBlank()&&(action=="add"||entryId==p.entryId)&&provider==p.provider&&revision==p.expected.revision+1&&filedAt.isNotBlank()&&source=="owner_contact_handle_change"&&effects.safe()
}
internal fun maskedContact(raw:String?):String?=raw?.trim()?.takeIf{it.isNotEmpty()}?.let{v->
 val at=v.lastIndexOf('@');if(at>0&&at<v.lastIndex)"•••@•••"+v.substringAfterLast('.').takeIf{it.length in 2..4&&'.' in v.substring(at)}?.let{"."+it}.orEmpty()
 else if(v.length<=4)"••••" else "••••"+v.takeLast(2)
}
internal interface ContactRefApi{
 @GET("api/profile/linked-accounts")suspend fun read():Response<RightsReply<ContactRefs>>
 @POST("api/profile/linked-accounts/filings")suspend fun file(@Header("Idempotency-Key") key:String,@Body cmd:JsonObject):Response<RightsReply<ContactFiling>>
 @GET("api/profile/linked-accounts/filings")suspend fun original(@Header("Idempotency-Key") key:String):Response<RightsReply<ContactFiling>>
}
