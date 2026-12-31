package com.zylod.wholesale.ui.account
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import com.zylod.wholesale.data.api.reviewedOwnerWire
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Response
import java.util.UUID

internal data class PhotoUi(val busy:Boolean=true,val guest:Boolean=false,val current:CurrentAvatar?=null,val pending:Boolean=false,val error:String?=null,val receipt:OriginalAvatar?=null)
internal class ProfilePhotoViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(PhotoUi());val state=m.asStateFlow()
 private var gen=0;private var task:Job?=null;private var token:String?=null;private var base="";private var api:ReviewedAvatarApi?=null
 private var owner="";private var scope="";private var key:String?=null;private val journal=ctx.getSharedPreferences("reviewed_avatar_key_v1",Context.MODE_PRIVATE)
 private companion object{val lock=Any()}
 fun active()=token!=null&&token==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 fun origin()=base
 private fun live(g:Int)=g==gen&&active()
 private suspend fun reserve(sc:String,k:String)=withContext(Dispatchers.IO){synchronized(lock){journal.getString(sc,null)==null&&journal.edit().putString(sc,k).commit()}}
 private suspend fun clear(sc:String,k:String)=withContext(Dispatchers.IO){synchronized(lock){journal.getString(sc,null)==k&&journal.edit().remove(sc).commit()}}
 fun load(){
  val g=++gen;task?.cancel();token=SessionManager.token();base="";api=null;owner="";scope="";key=null;m.value=PhotoUi()
  val t=token?:run{m.value=PhotoUi(busy=false,guest=true);return}
  task=viewModelScope.launch{try{
   val b=ServerConfig.resolve(ctx).trimEnd('/');if(g!=gen||SessionManager.token()!=t)return@launch;base=b
   val a=reviewedOwnerWire(b,t){active()&&token==t}.create(ReviewedAvatarApi::class.java);api=a
   val r=a.current();if(!live(g))return@launch;if(r.code()==401){m.value=PhotoUi(busy=false,guest=true);return@launch}
   val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data?:error("unreadable");owner=p.ownerId;scope=checkoutAttemptScope(b,owner)
   val k=synchronized(lock){journal.getString(scope,null)};if(!live(g))return@launch;key=k;m.value=PhotoUi(busy=false,current=p,pending=k!=null)
   if(k!=null)checkOriginal()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen)m.value=PhotoUi(busy=false,error="read")}}
 }
 fun replace(basis:CurrentAvatar,cropped:ByteArray){
   if(cropped.size !in 1..4*1024*1024)return
   file(basis,"replace",avatarDigest(cropped)){a,k->
     val text="text/plain".toMediaType();a.replace(k,MultipartBody.Part.createFormData("photo","reviewed-crop.jpg",cropped.toRequestBody("image/jpeg".toMediaType())),basis.revision.toString().toRequestBody(text),(basis.avatarUrl?:"").toRequestBody(text),"true".toRequestBody(text))
   }
 }
 fun remove(basis:CurrentAvatar){if(basis.hasCurrentPhoto)file(basis,"remove",null){a,k->a.remove(k,RemoveReviewedPhoto(basis.revision,basis.avatarUrl))}}
 private fun file(basis:CurrentAvatar,op:String,digest:String?,writer:suspend(ReviewedAvatarApi,String)->Response<AvatarReply<OriginalAvatar>>){
  val s=m.value;val a=api?:return;val g=gen;val sc=scope;val k=UUID.randomUUID().toString()
  if(!live(g)||s.busy||s.pending||key!=null||s.current!=basis||basis.ownerId!=owner||sc.isBlank())return
  m.value=s.copy(busy=true,error=null,receipt=null);task=viewModelScope.launch{try{
   if(!reserve(sc,k)){if(live(g))load();return@launch};if(!live(g))return@launch;key=k
   val r=try{writer(a,k)}catch(e:CancellationException){throw e}catch(_:Exception){null}
   if(!live(g))return@launch;val receipt=r?.body()?.takeIf{r.isSuccessful&&it.success&&it.data.matches(owner,basis.basis(),op,digest)}?.data
   if(receipt!=null){finish(g,sc,k,receipt);return@launch}
   val code=r?.errorBody()?.string()?.let{Regex("\\\"code\\\"\\s*:\\s*\\\"([A-Z_]+)\\\"").find(it)?.groupValues?.get(1)}
   if(r?.code() in listOf(400,409,413,415,422)&&code in setOf("AVATAR_CHANGED","REVIEW_AVATAR_REMOVAL","NO_AVATAR_TO_REMOVE","STATIC_AVATAR_REQUIRED","UNSUPPORTED_AVATAR_IMAGE","AVATAR_TOO_LARGE","AVATAR_IMAGE_COULD_NOT_BE_READ","REVIEW_PUBLIC_AVATAR")){
     val cleared=clear(sc,k);if(live(g)){if(cleared){key=null;m.value=s.copy(error=if(r?.code()==409)"changed" else "rejected")}else m.value=s.copy(pending=true,error="disk")};return@launch
   }
   m.value=s.copy(pending=true,error="pending");checkOriginal()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(live(g))m.value=s.copy(pending=key!=null,error=if(key!=null)"pending" else "disk")}}
 }
 private suspend fun finish(g:Int,sc:String,k:String,original:OriginalAvatar){
   val ok=clear(sc,k);if(!live(g))return
   if(!ok){m.value=m.value.copy(busy=false,pending=true,error="disk");return}
   key=null;val a=api?:return
   val latest=try{a.current().let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()&&it.data.ownerId==owner}?.data}}catch(e:CancellationException){throw e}catch(_:Exception){null}
   if(live(g))m.value=PhotoUi(busy=false,current=latest,receipt=original,error=if(latest==null)"read" else null)
 }
 fun checkOriginal(){
  val s=m.value;val g=gen;val a=api?:return;val sc=scope;val k=key?:return;if(!live(g)||s.busy||!s.pending)return
  m.value=s.copy(busy=true,error=null);task=viewModelScope.launch{try{
   val r=a.original(k);if(!live(g))return@launch
   val v=r.body()?.takeIf{r.code()==200&&it.success&&it.data.matches(owner)}?.data
   if(v!=null)finish(g,sc,k,v) else{
    val notFound=r.code()==404&&r.errorBody()?.string()?.contains("AVATAR_FILING_NOT_FOUND")==true
    m.value=s.copy(busy=false,pending=true,error=if(notFound)"notYet" else "pending")
   }
  }catch(e:CancellationException){throw e}catch(_:Exception){if(live(g))m.value=s.copy(busy=false,pending=true,error="pending")}}
 }
 /** Only after a read-only 404, following a separate explicit choice to abandon the local key.
  * A new edit must re-read/review the current server revision; competing edits cannot both win. */
 fun reviewAgainAfterMissing(){val s=m.value;val g=gen;val sc=scope;val k=key?:return
  if(!live(g)||s.busy||!s.pending||s.error!="notYet")return;m.value=s.copy(busy=true)
  task=viewModelScope.launch{val ok=clear(sc,k);if(live(g)){if(ok)load() else m.value=s.copy(error="disk")}}
 }
}
