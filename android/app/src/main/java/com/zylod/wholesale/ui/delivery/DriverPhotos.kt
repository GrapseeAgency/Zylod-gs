package com.zylod.wholesale.ui.delivery
import java.net.URI
import java.util.concurrent.TimeUnit
import kotlinx.serialization.Serializable
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.*

internal const val maxPrivatePhotoBytes=2*1024*1024
@Serializable internal data class PhotoAccess(val path:String,val expiresAt:String,val requiresSession:Boolean)
@Serializable internal data class DriverPhoto(val id:String,val orderId:String,val subOrderId:String,val assignmentId:String,val ordinal:Int,val note:String,val uploadedAt:String,
 val mimeType:String,val byteLength:Int,val width:Int,val height:Int,val source:String,val signatureRecorded:Boolean,val buyerReceipt:Boolean,val carrierVerified:Boolean,val access:PhotoAccess?=null)
@Serializable internal data class PhotoCapabilities(val canUpload:Boolean,val reason:String,val signatureCaptureAvailable:Boolean)
@Serializable internal data class PhotoIndex(val orderId:String,val subOrderId:String,val viewerRole:String,val assignmentId:String?,val capabilities:PhotoCapabilities,val assets:List<DriverPhoto>)
@Serializable internal data class PhotoIndexResult(val success:Boolean,val data:PhotoIndex)
@Serializable internal data class PhotoOriginalResult(val success:Boolean,val data:DriverPhoto)
internal interface DriverPhotoApi{
 @GET("api/delivery/orders/{order}/proof")suspend fun index(@Path("order")order:String,@Query("subOrderId")sub:String):Response<PhotoIndexResult>
 @GET("api/delivery/orders/{order}/proof")suspend fun original(@Path("order")order:String,@Query("subOrderId")sub:String,@Header("Idempotency-Key")key:String):Response<PhotoOriginalResult>
 @Multipart @POST("api/delivery/orders/{order}/proof")suspend fun file(@Path("order")order:String,@Query("subOrderId")sub:String,@Header("Idempotency-Key")key:String,@Part("expectedAssignmentId")a:RequestBody,@Part("note")note:RequestBody,@Part image:MultipartBody.Part):Response<PhotoOriginalResult>
 @Streaming @GET("api/delivery/orders/{order}/proof/{photo}/content")suspend fun bytes(@Path("order")order:String,@Path("photo")id:String,@Query("subOrderId")sub:String,@Query("grant")grant:String):Response<ResponseBody>
}
internal fun DriverPhoto.checked(r:ShipmentRoute)=id.matches(Regex("[A-Za-z0-9_-]{1,160}"))&&orderId==r.order&&subOrderId==r.shipment&&assignmentId.isNotBlank()&&ordinal in 1..5&&
 note.length<=200&&whenMs(uploadedAt)!=null&&mimeType=="image/jpeg"&&byteLength in 1..maxPrivatePhotoBytes&&width in 1..1800&&height in 1..1800&&source=="assigned_driver_photo"&&!signatureRecorded&&!buyerReceipt&&!carrierVerified
internal fun PhotoIndex.checked(r:ShipmentRoute,role:String)=orderId==r.order&&subOrderId==r.shipment&&viewerRole==role&&role in setOf("driver","buyer")&&!capabilities.signatureCaptureAvailable&&
 capabilities.canUpload==(capabilities.reason=="eligible")&&(!capabilities.canUpload||role=="driver"&&!assignmentId.isNullOrBlank()&&assets.size<5)&&assets.size<=5&&assets.distinctBy{it.id}.size==assets.size&&assets.distinctBy{it.ordinal}.size==assets.size&&
 assets.all{it.checked(r)&&(role!="driver"||it.assignmentId==assignmentId)}
/** Do not load a server-supplied URL through an image CDN or an unauthenticated image cache.
 * Only the opaque grant is passed to the statically defined same-origin typed endpoint. */
internal fun DriverPhoto.grant(r:ShipmentRoute,now:Long):String?{
 val a=access?:return null;val end=whenMs(a.expiresAt)?:return null
 if(!checked(r)||!a.requiresSession||end<=now||a.path.length>2800)return null
 val url=runCatching{URI(a.path)}.getOrNull()?:return null
 if(url.isAbsolute||url.rawAuthority!=null||url.rawFragment!=null||url.rawPath!="/api/delivery/orders/"+r.order+"/proof/"+id+"/content")return null
 val prefix="subOrderId="+r.shipment+"&grant=";val q=url.rawQuery?:return null
 return q.takeIf{it.startsWith(prefix)}?.removePrefix(prefix)?.takeIf{it.matches(Regex("[A-Za-z0-9._-]{1,2200}"))}
}
internal fun DriverPhoto.originalFor(r:ShipmentRoute,assignment:String,note:String?)=checked(r)&&access==null&&assignmentId==assignment&&(note==null||this.note==note)
internal fun DriverPhoto.readContent(body:ResponseBody):ByteArray?=body.use{b->
 if(b.contentType()?.let{it.type=="image"&&it.subtype=="jpeg"}!=true||b.contentLength() !in setOf(-1L,byteLength.toLong()))return@use null
 val bs=b.byteStream();val data=ByteArray(byteLength);var off=0
 while(off<data.size){val n=bs.read(data,off,data.size-off);if(n<=0)return@use null;off+=n}
 if(bs.read()!=-1||data.size<4||data[0]!=0xff.toByte()||data[1]!=0xd8.toByte()||data[data.size-2]!=0xff.toByte()||data.last()!=0xd9.toByte())null else data
}
