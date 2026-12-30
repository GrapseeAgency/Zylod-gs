package com.zylod.wholesale.ui.reviews

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.io.File
import java.util.UUID
import java.security.MessageDigest

internal enum class ComposerIssue { Select,Login,Buyer,Missing,Unavailable,Existing,Changed,Rejected,Limited,Storage,Unknown,NoReceipt,Photo }
internal data class LocalReviewPhoto(val key:String,val bytes:ByteArray,val failed:Boolean=false,val waiting:PendingPhotoRef?=null)
internal data class ReviewComposer(val product:ReviewedProduct?=null,val origin:String?=null,val draft:BuyerReviewDraft=BuyerReviewDraft(),
    val pending:String?=null,val confirmedAbsent:Boolean=false,val receipt:NativeReviewRecord?=null,val existing:NativeReviewRecord?=null,
    val localPhotos:List<LocalReviewPhoto> = emptyList(),val busy:Boolean=false,val uploadKey:String?=null,val issue:ComposerIssue?=null)
internal class WriteReviewViewModel(private val context:Context,private val key:String?):ViewModel(){
    private val _state=MutableStateFlow(ReviewComposer(busy=true));val state=_state.asStateFlow()
    private var job:Job?=null;private var generation=0;private var session:String?=null
    private var owner:String?=null;private var storeKey:String?=null;private var api:NativeReviewFilingApi?=null
    private val store get()=ZylodApp.instance.securePrefs
    private fun scoped(vararg bits:String):String="buyer_review_v1_"+MessageDigest.getInstance("SHA-256")
        .digest(bits.joinToString(""){it.length.toString()+":"+it}.toByteArray(Charsets.UTF_8))
        .joinToString(""){"%02x".format(it)}
    private fun live()=session!=null && session==SessionManager.token()
    private fun persist(v:SavedBuyerReview,sync:Boolean=false):Boolean {
        val k=storeKey?:return false
        return runCatching{val edit=store.edit().putString(k,ApiClient.json.encodeToString(SavedBuyerReview.serializer(),v))
            if(sync)edit.commit() else {edit.apply();true}}.getOrDefault(false)
    }
    private fun photoFile(k:String,op:String):File {
        require(runCatching{UUID.fromString(op).toString()==op}.getOrDefault(false))
        return File(File(context.cacheDir,"review-drafts"),scoped("image",k,op)+".jpg")
    }
    private fun currentlySaved(d:BuyerReviewDraft,photos:List<LocalReviewPhoto> = _state.value.localPhotos)=
        SavedBuyerReview(d,pendingPhotos=photos.mapNotNull{it.waiting})
    private fun freezeIssue(f:ComposerIssue){_state.update{it.copy(busy=false,uploadKey=null,issue=f)}}
    fun load(){
        val gen=++generation;job?.cancel();session=null;owner=null;api=null;storeKey=null
        _state.value=ReviewComposer(busy=true)
        if(key==null){freezeIssue(ComposerIssue.Select);return}
        val tok=SessionManager.token()?:run{freezeIssue(ComposerIssue.Login);return}
        session=tok
        job=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context)
                // Pin this work to the observed account. No automatic write retry or cross-origin redirect.
                val http=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
                    .addInterceptor{chain->check(tok==SessionManager.token());chain.proceed(chain.request().newBuilder().header("Authorization","Bearer "+tok).build())}.build()
                val wire=Retrofit.Builder().baseUrl(base.trimEnd('/')+"/").client(http)
                    .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
                val user=wire.create(ProfileApi::class.java).me()
                if(gen!=generation||!live())return@launch
                if(user.code()==401){freezeIssue(ComposerIssue.Login);return@launch}
                val me=user.body()?.takeIf{user.isSuccessful&&it.success}?.data?:error("Profile unavailable")
                if(me.userType!="buyer" || me.id.isBlank()){freezeIssue(ComposerIssue.Buyer);return@launch}
                val alias=scoped("alias",base,me.id,key)
                val pre=wire.create(NativeReviewArchiveApi::class.java).product(key)
                val product=pre.body()?.data?.takeIf{pre.isSuccessful}?.let{verifiedReviewProduct(key,it)}
                val canonical=product?.id ?: store.getString(alias,null)
                if(canonical.isNullOrBlank()){freezeIssue(if(pre.code()==404)ComposerIssue.Missing else ComposerIssue.Unavailable);return@launch}
                val k=scoped("draft",base,me.id,canonical)
                val raw=store.getString(k,null)
                val saved=raw?.let{ApiClient.json.decodeFromString(SavedBuyerReview.serializer(),it)}?:SavedBuyerReview()
                if(gen!=generation||!live())return@launch
                if(product==null && saved.pendingKey==null){freezeIssue(if(pre.code()==404)ComposerIssue.Missing else ComposerIssue.Unavailable);return@launch}
                val display=product?:ReviewedProduct(id=canonical)
                val filing=wire.create(NativeReviewFilingApi::class.java)
                owner=me.id;storeKey=k;api=filing
                if(product!=null)store.edit().putString(alias,canonical).apply()
                val restored=withContext(Dispatchers.IO){
                    saved.pendingPhotos.take(reviewPhotoLimit).map{ref->
                        val f=photoFile(k,ref.key)
                        val b=runCatching{if(f.isFile && f.length()==ref.size.toLong() && ref.size in 1..reviewPhotoMaxBytes)f.readBytes()else byteArrayOf()}.getOrDefault(byteArrayOf())
                        LocalReviewPhoto(ref.key,b.takeIf{it.isNotEmpty()&&samePreparedPhoto(ref,it)}?:byteArrayOf(),true,ref)
                    }
                }
                if(gen!=generation||!live())return@launch
                val next=ReviewComposer(display,base,saved.draft,saved.pendingKey,localPhotos=restored)
                if(saved.pendingKey!=null){_state.value=next.copy(issue=ComposerIssue.Unknown);return@launch}
                val mine=filing.mine(canonical)
                if(gen!=generation||!live())return@launch
                if(!mine.isSuccessful || mine.body()?.success!=true){freezeIssue(if(mine.code()==429)ComposerIssue.Limited else ComposerIssue.Unavailable);return@launch}
                val previous=mine.body()?.data
                if(previous!=null && checkedOwnRoot(canonical,previous)==null){freezeIssue(ComposerIssue.Unavailable);return@launch}
                _state.value=next.copy(existing=previous,issue=if(previous==null)null else ComposerIssue.Existing)
            }catch(e:CancellationException){throw e}catch(_:Exception){if(gen==generation)freezeIssue(if(live())ComposerIssue.Unavailable else ComposerIssue.Login)}
        }
    }
    private fun editable()=live() && _state.value.let{it.product!=null&&!it.busy&&it.pending==null&&it.receipt==null&&it.existing==null}
    fun edit(d:BuyerReviewDraft){
        if(!editable())return
        if(persist(currentlySaved(d)))_state.update{it.copy(draft=d,issue=null)} else freezeIssue(ComposerIssue.Storage)
    }
    fun photoProblem(){if(editable())freezeIssue(ComposerIssue.Photo)}
    fun pick(uri:Uri,onDone:()->Unit={}){
        if(!editable() || _state.value.let{it.localPhotos.size+it.draft.photos.size>=reviewPhotoLimit && it.localPhotos.none{p->p.bytes.isEmpty()}}){onDone();return}
        val gen=generation
        _state.update{it.copy(busy=true,issue=null)}
        job=viewModelScope.launch{
            try{val bytes=prepareReviewPhoto(context,uri)
                if(gen==generation&&live())_state.update{v->
                    val missing=v.localPhotos.firstOrNull{it.bytes.isEmpty() && it.waiting?.let{r->samePreparedPhoto(r,bytes)}==true}
                    if(missing!=null)v.copy(busy=false,localPhotos=v.localPhotos.map{if(it.key==missing.key)it.copy(bytes=bytes)else it})
                    else if(v.localPhotos.any{it.bytes.isEmpty()})v.copy(busy=false,issue=ComposerIssue.Photo)
                    else v.copy(busy=false,localPhotos=v.localPhotos+LocalReviewPhoto(UUID.randomUUID().toString(),bytes))
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){if(gen==generation)freezeIssue(ComposerIssue.Photo)}
            finally{onDone()}
        }
    }
    fun removeLocal(key:String){
        if(!editable())return
        val old=_state.value;val keep=old.localPhotos.filterNot{it.key==key}
        if(persist(currentlySaved(old.draft,keep),true)){
            storeKey?.let{photoFile(it,key).delete()};_state.update{it.copy(localPhotos=keep)}
        }else freezeIssue(ComposerIssue.Storage)
    }
    fun upload(key:String){
        if(!editable())return
        val old=_state.value;val p=old.localPhotos.firstOrNull{it.key==key&&it.bytes.isNotEmpty()}?:return
        val id=old.product?.id?:return;val who=owner?:return;val svc=api?:return;val gen=generation
        _state.update{it.copy(busy=true,uploadKey=key,issue=null)}
        job=viewModelScope.launch{
            try{
                val scope=storeKey?:error("Scope changed")
                val staged=withContext(Dispatchers.IO){
                    val ref=p.waiting?:PendingPhotoRef(key,p.bytes.size,photoDigest(p.bytes))
                    check(samePreparedPhoto(ref,p.bytes))
                    val f=photoFile(scope,key);check(f.parentFile?.let{it.isDirectory||it.mkdirs()}==true)
                    if(!f.isFile || f.length()!=p.bytes.size.toLong())f.writeBytes(p.bytes)
                    old.localPhotos.map{if(it.key==key)it.copy(waiting=ref)else it}
                }
                if(gen!=generation||!live())return@launch
                if(!persist(currentlySaved(old.draft,staged),true)){freezeIssue(ComposerIssue.Storage);return@launch}
                _state.update{it.copy(localPhotos=staged)}
                val part=MultipartBody.Part.createFormData("file","review-photo.jpg",p.bytes.toRequestBody("image/jpeg".toMediaType()))
                val r=svc.upload(key,part,id.toRequestBody("text/plain".toMediaType()))
                if(gen!=generation||!live())return@launch
                val ref=if(r.code() in setOf(200,201) && r.body()?.success==true)acceptedReviewPhoto(old.origin.orEmpty(),id,who,key,p.bytes.size,r.body()?.data) else null
                if(ref==null)throw IllegalStateException()
                val d=old.draft.copy(photos=(old.draft.photos+ref).distinct())
                val remaining=staged.filterNot{it.key==key}
                if(!persist(currentlySaved(d,remaining),true))throw IllegalStateException()
                photoFile(scope,key).delete()
                _state.update{it.copy(busy=false,uploadKey=null,localPhotos=it.localPhotos.filterNot{item->item.key==key},draft=d,issue=null)}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(gen==generation)_state.update{it.copy(busy=false,uploadKey=null,issue=ComposerIssue.Photo,localPhotos=it.localPhotos.map{item->if(item.key==key)item.copy(failed=true)else item})}}
        }
    }
    fun submit(reviewed:Boolean,recover:Boolean=false){
        val s=_state.value;val id=s.product?.id?:return
        if(!live()||s.busy||s.receipt!=null||s.existing!=null||s.localPhotos.isNotEmpty())return
        val body=s.draft.body(id)?.copy(recoverOnly=recover)?:return
        if(recover&&s.pending==null || !recover&&!(maySendNewReview(s.pending,reviewed,s.draft) || reviewed&&s.pending!=null&&s.confirmedAbsent))return
        val op=s.pending?:UUID.randomUUID().toString();val svc=api?:return;val gen=generation
        _state.update{it.copy(busy=true,issue=null,confirmedAbsent=false)}
        job=viewModelScope.launch{
            try{
                if(!withContext(Dispatchers.IO){persist(SavedBuyerReview(s.draft,op),true)}){if(gen==generation)freezeIssue(ComposerIssue.Storage);return@launch}
                if(gen!=generation||!live())return@launch
                _state.update{it.copy(pending=op)}
                val r=svc.file(op,body)
                if(gen!=generation||!live())return@launch
                val record=checkedReviewReceipt(r.code(),r.body(),body)
                if(record!=null){
                    // Retain the original key alongside the scoped encrypted draft. A later reopen
                    // can recover the same receipt, even if the public product has been withdrawn.
                    _state.update{it.copy(busy=false,pending=op,receipt=record,issue=null)};return@launch
                }
                val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
                if(recover && r.code()==409 && code=="filing_not_found"){
                    _state.update{it.copy(busy=false,confirmedAbsent=true,issue=ComposerIssue.NoReceipt)};return@launch
                }
                if(r.code()==409 && code=="review_exists"){
                    if(persist(SavedBuyerReview(s.draft),true))load() else freezeIssue(ComposerIssue.Storage);return@launch
                }
                freezeIssue(when{r.code()==409 && code=="filing_changed"->ComposerIssue.Changed;r.code()==429->ComposerIssue.Limited
                    r.code()==401->ComposerIssue.Login;r.code() in setOf(400,422)->ComposerIssue.Rejected;else->ComposerIssue.Unknown})
            }catch(e:CancellationException){throw e}catch(_:Exception){if(gen==generation)freezeIssue(if(live())ComposerIssue.Unknown else ComposerIssue.Login)}
        }
    }
    fun editAfterAbsent(){val s=_state.value;if(live()&&!s.busy&&s.confirmedAbsent&&persist(SavedBuyerReview(s.draft),true))_state.update{it.copy(pending=null,confirmedAbsent=false,issue=null)}}
}
