package com.zylod.wholesale.ui.wishlist

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*
import java.security.MessageDigest
import java.util.UUID

private fun cid(v:String?)=v!=null&&v.isNotBlank()&&v.length<=190
private fun revision(v:String?)=v!=null&&v.matches(Regex("[a-f0-9]{64}"))
private val actions=setOf("create","edit","delete","add","remove")
@Serializable internal data class PrivateFolder(val id:String,val name:String,val description:String?,val privacy:String,val recordCount:Int,val updatedAt:String,val revision:String?=null,val publiclyListedConfirmed:Boolean?=null){
 fun valid(detail:Boolean)=cid(id)&&name.isNotBlank()&&recordCount>=0&&privacy.isNotBlank()&&updatedAt.isNotBlank()&&(!detail||revision(revision)&&publiclyListedConfirmed==false)
}
@Serializable internal data class PrivateFolders(val ownerId:String,val scope:String,val totalMatching:Int,val rows:List<PrivateFolder>,val next:String?){
 fun valid(owner:String)=owner.isNotBlank()&&ownerId==owner&&scope=="owned_collections"&&totalMatching>=rows.size&&rows.all{it.valid(false)}&&rows.distinctBy{it.id}.size==rows.size&&(next==null||rows.isNotEmpty()&&next.isNotBlank())
}
@Serializable internal data class PrivateMember(val id:String,val addedAt:String,val product:ShelfProduct)
@Serializable internal data class PrivateMembers(val ownerId:String,val scope:String,val collection:PrivateFolder,val totalMatching:Int,val rows:List<PrivateMember>,val next:String?){
 fun valid(o:String,id:String,one:String?=null)=o.isNotBlank()&&ownerId==o&&scope=="owned_collection_members"&&collection.id==id&&collection.valid(true)&&totalMatching==collection.recordCount&&totalMatching>=rows.size&&rows.all{cid(it.id)&&it.addedAt.isNotBlank()&&it.product.valid()}&&rows.distinctBy{it.id}.size==rows.size&&(one==null||rows.singleOrNull()?.id==one&&next==null)&&(next==null||rows.isNotEmpty()&&next.isNotBlank())
}
/** Raw JSON is deliberately an action-specific body: absent fields and explicit nulls differ on this API. */
internal data class FolderEdit(val owner:String,val action:String,val folder:PrivateFolder?=null,val name:String="",val description:String="",val chosen:List<String> = emptyList(),val memberId:String?=null){
 fun body():JsonObject? {
    if(!cid(owner)||action !in actions||(action=="create")!=(folder==null)||folder?.valid(true)==false)return null
    val n=name.trim();val desc=description.trim()
    when(action){
        "edit","create"->if(n.isBlank()||n.codePointCount(0,n.length)>50||desc.codePointCount(0,desc.length)>200||n.any(Char::isISOControl)||n.contains('\u0000')||desc.contains('\u0000'))return null
        "add"->if(chosen.isEmpty()||chosen.size>100||chosen.distinct().size!=chosen.size||chosen.any{!cid(it)})return null
        "remove"->if(!cid(memberId))return null
    }
    return buildJsonObject{
      put("ownerId",owner);put("action",action);put("collectionId",folder?.id?.let(::JsonPrimitive)?:JsonNull);put("revision",folder?.revision?.let(::JsonPrimitive)?:JsonNull)
      when(action){"edit","create"->{put("name",n);put("description",desc.ifBlank{null}?.let(::JsonPrimitive)?:JsonNull)}
          "add"->put("productIds",JsonArray(chosen.sorted().map(::JsonPrimitive)));"remove"->put("memberId",memberId);else->Unit}
    }
 }
 fun freeze():FrozenFolder?=body()?.let{val hash=MessageDigest.getInstance("SHA-256").digest(it.toString().toByteArray(Charsets.UTF_8)).joinToString(""){b->"%02x".format(b)}
     FrozenFolder(owner,action,folder?.id,hash,UUID.randomUUID().toString(),if(action=="add")chosen.size else null)}
}
@Serializable internal data class FrozenFolder(val owner:String,val action:String,val folderId:String?,val expectedHash:String,val key:String,val selectedCount:Int?){
 fun valid()=cid(owner)&&action in actions&&(if(action=="create")folderId==null else cid(folderId))&&revision(expectedHash)&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))&&(if(action=="add")selectedCount!=null&&selectedCount in 1..100 else selectedCount==null)
 fun matches(r:FolderOriginal)=valid()&&r.ownerId==owner&&r.action==action&&cid(r.collectionId)&&(folderId==null||folderId==r.collectionId)&&r.intentHash==expectedHash&&!r.shareLinkIssued&&!r.orderCreated&&r.filedAt.isNotBlank()&&
   r.recordCountAfter>=0&&r.affectedMembers>=0&&when(action){"create"->r.privacyAtFiling=="PRIVATE"&&r.affectedMembers==0&&r.recordCountAfter==0;"edit"->r.affectedMembers==0&&r.privacyAtFiling!=null;"remove"->r.affectedMembers==1&&r.privacyAtFiling!=null;"add"->r.affectedMembers in 0..(selectedCount?:-1)&&r.privacyAtFiling!=null;"delete"->r.privacyAtFiling==null&&r.recordCountAfter==0;else->false}
}
@Serializable internal data class FolderOriginal(val ownerId:String,val collectionId:String,val action:String,val intentHash:String,val privacyAtFiling:String?,val affectedMembers:Int,val recordCountAfter:Int,val filedAt:String,val shareLinkIssued:Boolean,val orderCreated:Boolean)
internal interface PrivateCollectionApi {
 @GET("api/buyer/collections-register")suspend fun folders(@Query("limit")limit:Int=20,@Query("after")after:String?=null):Response<OwnerReply<PrivateFolders>>
 @GET("api/buyer/collections-register")suspend fun members(@Query("id")id:String,@Query("limit")limit:Int?,@Query("after")after:String?=null,@Query("memberId")one:String?=null):Response<OwnerReply<PrivateMembers>>
 @GET("api/buyer/collections-register")suspend fun original(@Header("Idempotency-Key")key:String):Response<OwnerReply<FolderOriginal>>
 @POST("api/buyer/collections-register")suspend fun file(@Header("Idempotency-Key")key:String,@Body intent:JsonObject):Response<OwnerReply<FolderOriginal>>
}
