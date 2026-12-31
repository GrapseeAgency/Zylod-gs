package com.zylod.wholesale.ui.account
import kotlinx.serialization.Serializable
import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.Response
import retrofit2.http.*
import kotlin.math.roundToInt

@Serializable internal data class PhotoBasis(val revision:Int,val avatarUrl:String?)
@Serializable internal data class AvatarPixels(val width:Int,val height:Int,val byteLength:Int,val mimeType:String,val metadataRetained:Boolean){
 fun valid()=width in 1..1024&&height in 1..1024&&byteLength in 1..1048576&&mimeType=="image/jpeg"&&!metadataRetained
}
@Serializable internal data class CurrentAvatar(val ownerId:String,val revision:Int,val avatarUrl:String?,val source:String,val hasCurrentPhoto:Boolean,val publicPhoto:Boolean?,val image:AvatarPixels?,val currentManagedBytesRevocable:Boolean){
 fun basis()=PhotoBasis(revision,avatarUrl)
 fun valid()=ownerId.isNotBlank()&&revision>=0&&hasCurrentPhoto==(avatarUrl!=null)&&when(source){
  "managed_public_avatar"->publicPhoto==true&&currentManagedBytesRevocable&&image?.valid()==true&&avatarPath(avatarUrl)
  "none"->avatarUrl==null&&publicPhoto==false&&image==null&&!currentManagedBytesRevocable
  "legacy_reference"->!avatarUrl.isNullOrBlank()&&publicPhoto==null&&image==null&&!currentManagedBytesRevocable
  else->false
 }
}
private fun avatarPath(raw:String?)=raw!=null&&Regex("/api/public/avatars/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}").matches(raw)
@Serializable internal data class OriginalAvatar(val id:String,val ownerId:String,val operation:String,val previous:PhotoBasis,val result:PhotoBasis,val submittedSha256:String?,val image:AvatarPixels?,val retiredPrevious:String,val filedAt:String,val source:String,val publicAtFiling:Boolean,val privateAttachment:Boolean){
 fun matches(owner:String,review:PhotoBasis?=null,op:String?=null,digest:String?=null)=id.isNotBlank()&&ownerId==owner&&source=="owner_reviewed_avatar_change"&&!privateAttachment&&filedAt.isNotBlank()&&retiredPrevious in setOf("no_previous_photo","managed_public_copy_revoked","legacy_reference_unlinked")&&previous.revision>=0&&result.revision==previous.revision+1&&(review==null||previous==review)&&(op==null||op==operation)&&when(operation){
  "remove"->previous.avatarUrl!=null&&result.avatarUrl==null&&image==null&&submittedSha256==null&&!publicAtFiling
  "replace"->publicAtFiling&&avatarPath(result.avatarUrl)&&image?.valid()==true&&submittedSha256?.matches(Regex("[a-f0-9]{64}"))==true&&(digest==null||digest==submittedSha256)
  else->false
 }
}
@Serializable internal data class RemoveReviewedPhoto(val expectedRevision:Int,val expectedAvatarUrl:String?,val removeReviewedPhoto:Boolean=true)
@Serializable internal data class AvatarReply<T>(val success:Boolean,val data:T)
internal interface ReviewedAvatarApi{
 @GET("api/profile/photo")suspend fun current():Response<AvatarReply<CurrentAvatar>>
 @GET("api/profile/photo")suspend fun original(@Header("Idempotency-Key")key:String):Response<AvatarReply<OriginalAvatar>>
 @Multipart @POST("api/profile/photo")suspend fun replace(@Header("Idempotency-Key")key:String,@Part photo:MultipartBody.Part,@Part("expectedRevision")revision:RequestBody,@Part("expectedAvatarUrl")oldUrl:RequestBody,@Part("publishAsPublicAvatar")published:RequestBody):Response<AvatarReply<OriginalAvatar>>
 @HTTP(method="DELETE",path="api/profile/photo",hasBody=true)suspend fun remove(@Header("Idempotency-Key")key:String,@Body reviewed:RemoveReviewedPhoto):Response<AvatarReply<OriginalAvatar>>
}
internal data class AvatarCrop(val zoom:Float=1f,val across:Float=.5f,val down:Float=.5f){
 fun window(width:Int,height:Int):AvatarWindow{
  require(width>0&&height>0&&zoom.isFinite()&&across.isFinite()&&down.isFinite());val min=minOf(width,height)
  val side=(min/zoom.coerceIn(1f,4f)).roundToInt().coerceIn(1,min)
  return AvatarWindow(((width-side)*across.coerceIn(0f,1f)).roundToInt(),((height-side)*down.coerceIn(0f,1f)).roundToInt(),side)
 }
}
internal data class AvatarWindow(val x:Int,val y:Int,val side:Int)
internal fun avatarDigest(bytes:ByteArray)=java.security.MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it.toInt() and 255)}
