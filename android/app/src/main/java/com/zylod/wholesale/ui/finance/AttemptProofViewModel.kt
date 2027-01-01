package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.account.contactDigest
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import com.zylod.wholesale.ui.wallet.PrivateMoneyDraft
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import retrofit2.Response

internal data class ProofUi(val busy:Boolean=true,val owner:String?=null,val view:ProofView?=null,val pending:ProofKey?=null,
    val receipt:FiledProof?=null,val absent:Boolean=false,val refused:Boolean=false,val problem:String?=null,val privateImage:ByteArray?=null)

internal class AttemptProofViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ProofUi());val state=m.asStateFlow()
 private var generation=0;private var job:Job?=null;private var token:String?=null;private var host="";private var keyName:String?=null
 private var api:AttemptProofApi?=null;private var attempt="";private var order=""
 fun live()=token!=null && SessionManager.token()==token && host.isNotBlank() && ServerConfig.cached(ctx)?.trimEnd('/')==host
 fun accepts(v:ProofView)=live()&&m.value.view===v&&v.canFile&&m.value.receipt==null
 private fun valid(g:Int)=g==generation&&live()
 fun leave(){generation++;job?.cancel();token=null;host="";keyName=null;api=null;attempt="";order="";m.value=ProofUi()}
 private fun retain(f:ProofKey?):Boolean{
    if(!live())return false;val k=keyName?:return false
    return runCatching {val prefs=ZylodApp.instance.securePrefs;val saved=prefs.getString(k,null)?.let{ApiClient.json.decodeFromString(ProofKey.serializer(),it)}
       if(saved!=null && saved.key!=(f?.key?:m.value.pending?.key))return false
       val e=prefs.edit();if(f==null)e.remove(k)else e.putString(k,ApiClient.json.encodeToString(ProofKey.serializer(),f));e.commit()
    }.getOrDefault(false)
 }
 private fun code(r:Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 fun enter(id:String,po:String){
    leave();val g=generation;val t=SessionManager.token()?:run{m.value=ProofUi(false,problem="login");return}
    token=t;attempt=id;order=po
    job=viewModelScope.launch {try{
       val base=ServerConfig.resolve(ctx).trimEnd('/');if(g!=generation||t!=SessionManager.token())return@launch;host=base
       val wire=reviewedOwnerWire(base,t){valid(g)};val profile=wire.create(CurrentProfileApi::class.java).profile()
       if(!valid(g))return@launch
       val owner=profile.body()?.takeIf{profile.isSuccessful&&it.success&&it.data.valid()}?.data?.id
       if(owner==null){m.value=ProofUi(false,problem=if(profile.code()==401)"login" else "read");return@launch}
       val a=wire.create(AttemptProofApi::class.java);val k="private_payment_proof_113_"+contactDigest(base,owner+"|"+id+"|"+po)
       val frozen=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(ProofKey.serializer(),it)}
       require(frozen==null||frozen.valid()&&frozen.owner==owner&&frozen.attempt==id&&frozen.order==po)
       val v=try{val r=a.view(id,po);r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,id,po)}?.data}catch(e:CancellationException){throw e}catch(_:Exception){null}
       if(!valid(g))return@launch;keyName=k;api=a
       m.value=ProofUi(frozen!=null,owner,v,frozen,problem=if(v==null)"read" else null)
       if(frozen!=null)read(frozen,a,g)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(g==generation)m.value=ProofUi(false,problem="read")} }
 }
 fun submit(d:ProofDraft){
    val s=m.value;val a=api?:return;val v=s.view?:return
    if(s.busy||!accepts(v)||d.expected!=v.review()||s.pending!=null&&!s.absent||s.refused)return
    val f=s.pending?:ProofKey.freeze(d,PrivateMoneyDraft::mark)
    if(f==null||!f.accepts(d,PrivateMoneyDraft::mark)){m.value=s.copy(problem="different");return}
    if(!retain(f)){m.value=s.copy(problem="storage");return}
    val g=generation;m.value=s.copy(busy=true,pending=f,absent=false,problem=null)
    job=viewModelScope.launch{try{
       val r=a.file(f.attempt,f.order,f.key,d.body());if(!valid(g))return@launch
       val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data,PrivateMoneyDraft::mark)}?.data
       if(ack!=null){m.value=m.value.copy(busy=false,receipt=ack,problem=null);return@launch}
       val known=r.code() in setOf(409,413,415,422) && code(r) in setOf("ATTEMPT_NOT_ACCEPTING_PROOF","REVIEWED_ATTEMPT_CHANGED","PROOF_ALREADY_RECORDED","INVALID_PROOF_IMAGE","PROOF_IMAGE_TOO_LARGE","NOTE_OR_PRIVATE_IMAGE_REQUIRED","INVALID_REVIEW")
       read(f,a,g,known)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))read(f,a,g)} }
 }
 private suspend fun read(f:ProofKey,a:AttemptProofApi,g:Int,refused:Boolean=false){
    try{val r=a.original(f.attempt,f.order,f.key);if(!valid(g))return
       val ack=r.body()?.takeIf{r.isSuccessful&&it.success&&f.matches(it.data,PrivateMoneyDraft::mark)}?.data
       if(ack!=null){m.value=m.value.copy(busy=false,receipt=ack,absent=false,refused=false,problem=null);return}
       val absent=r.code()==404 && code(r)=="PROOF_RECEIPT_NOT_FOUND"
       m.value=m.value.copy(busy=false,absent=absent,refused=refused&&absent,problem=if(refused&&absent)"refused" else "unknown")
    }catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))m.value=m.value.copy(busy=false,problem="unknown")}
 }
 fun recover(){val s=m.value;val a=api?:return;val f=s.pending?:return;if(!live()||s.busy)return
    val g=generation;m.value=s.copy(busy=true,privateImage=null);job=viewModelScope.launch{read(f,a,g,s.refused)} }
 fun fresh(){if(!m.value.busy&&m.value.refused&&m.value.absent&&retain(null))enter(attempt,order)}
 fun image(){
    val s=m.value;val a=api?:return;val r=s.receipt?:s.view?.proof?:return;val info=r.image?:return
    if(!live()||s.busy||!r.valid(attempt,order))return
    val g=generation;m.value=s.copy(busy=true,privateImage=null,problem=null)
    job=viewModelScope.launch{try{
       val response=a.image(attempt,order);val body=response.body()?:error("no image")
       val bytes=body.use { b->require(response.isSuccessful && b.contentType()?.toString()?.substringBefore(";")=="image/jpeg")
           val len=b.contentLength();require(len<0L || len==info.size.toLong());withContext(Dispatchers.IO){b.byteStream().use{com.zylod.wholesale.ui.reviews.boundedReviewPhoto(it,proofImageLimit)}} }
       require(bytes.size==info.size);if(valid(g))m.value=s.copy(busy=false,privateImage=bytes)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(valid(g))m.value=s.copy(busy=false,privateImage=null,problem="image")}
    }
 }
 fun hideImage(){m.value=m.value.copy(privateImage=null)}
}
