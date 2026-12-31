package com.zylod.wholesale.ui.account
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.awt.image.BufferedImage
import java.io.ByteArrayOutputStream
import java.util.UUID
import javax.imageio.ImageIO
fun main(){try{runBlocking{
 val base=System.getenv("QA_BASE")!!;check(System.getenv("ZYLOD_QA_DISPOSABLE_DB")=="1"&&Regex("http://127[.]0[.]0[.]1:[0-9]{4,5}").matches(base))
 fun account(t:String)=reviewedOwnerWire(base,t){true}.create(ReviewedAvatarApi::class.java)
 val a=account(readln());val b=account(readln());val p=a.current().body()!!.data;check(p.valid()&&p.source=="legacy_reference"&&p.publicPhoto==null);check(b.current().body()!!.data.source=="none")
 val pixels=BufferedImage(81,81,BufferedImage.TYPE_INT_RGB);for(x in 0..80)for(y in 0..80)pixels.setRGB(x,y,((x*3) shl 16) or ((y*3) shl 8) or 128)
 val bytes=ByteArrayOutputStream().use{check(ImageIO.write(pixels,"jpeg",it));it.toByteArray()};val key=UUID.randomUUID().toString();val key2=UUID.randomUUID().toString();val text="text/plain".toMediaType()
 suspend fun write()=a.replace(key,MultipartBody.Part.createFormData("photo","reviewed-crop.jpg",bytes.toRequestBody("image/jpeg".toMediaType())),p.revision.toString().toRequestBody(text),p.avatarUrl!!.toRequestBody(text),"true".toRequestBody(text))
 check(a.original(key).code()==404);val filed=write();check(filed.code()==201);val original=filed.body()!!.data;check(original.retiredPrevious=="legacy_reference_unlinked");check(original.matches(p.ownerId,p.basis(),"replace",avatarDigest(bytes)));check(write().body()!!.data==original&&a.original(key).body()!!.data==original&&b.original(key).code()==404)
 fun media(path:String,fn:(okhttp3.Response)->Unit){val req=Request.Builder().url(base+path).build();OkHttpClient().newCall(req).execute().use(fn)}
 val current=a.current().body()!!.data;check(current.valid()&&current.basis()==original.result&&current.publicPhoto==true);media(current.avatarUrl!!){check(it.code==200&&it.body!!.contentType().toString()=="image/jpeg")}
 check(a.remove(UUID.randomUUID().toString(),RemoveReviewedPhoto(p.revision,p.avatarUrl)).code()==409)
 val removed=a.remove(key2,RemoveReviewedPhoto(current.revision,current.avatarUrl));val ack=removed.body()!!.data;check(removed.code()==201&&ack.matches(p.ownerId,current.basis(),"remove")&&ack.retiredPrevious=="managed_public_copy_revoked")
 val after=a.current().body()!!.data;check(after.valid()&&after.source=="none"&&after.basis()==ack.result);check(a.original(key).body()!!.data==original&&a.original(key2).body()!!.data==ack&&b.original(key2).code()==404)
 media(current.avatarUrl){check(it.code==404)};println("Native 090 original recovered after a later removal; stale removal refused, public normalized JPEG retired, independent owner unchanged, metadata-free historical evidence never became the current photo.")
}}catch(e:Throwable){e.printStackTrace();kotlin.system.exitProcess(1)};kotlin.system.exitProcess(0)}
