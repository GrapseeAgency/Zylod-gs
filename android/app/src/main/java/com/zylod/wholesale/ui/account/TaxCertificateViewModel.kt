package com.zylod.wholesale.ui.account
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class CertificateUi(val busy:Boolean=true,val guest:Boolean=false,val view:CertificateView?=null,val pending:CertificatePending?=null,val receipt:CertificateOriginal?=null,val current:TaxDoc?=null,val mime:String?=null,val size:Int=0,val width:Int=0,val height:Int=0,val missing:Boolean=false,val issue:String?=null)
internal class TaxCertificateViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(CertificateUi());val state=m.asStateFlow();private var generation=0;private var job:Job?=null;private var token:String?=null;private var origin="";private var slot:String?=null;private var api:TaxCertificateApi?=null;private var register:TaxRegisterApi?=null
 private var selected:ByteArray?=null
 fun active()=token!=null&&SessionManager.token()==token&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 private fun clearBytes(){selected?.fill(0);selected=null}
 fun close(){generation++;job?.cancel();clearBytes();token=null;origin="";m.value=CertificateUi()}
 override fun onCleared(){clearBytes();super.onCleared()}
 private fun save(f:CertificatePending?):Boolean{val k=slot?:return false;if(!active())return false;return runCatching{val e=ZylodApp.instance.securePrefs.edit();if(f==null)e.remove(k)else e.putString(k,ApiClient.json.encodeToString(CertificatePending.serializer(),f));e.commit()}.getOrDefault(false)}
 fun load(){val n=++generation;job?.cancel();clearBytes();token=SessionManager.token();origin="";slot=null;api=null;register=null;val t=token?:run{m.value=CertificateUi(false,guest=true);return};m.value=CertificateUi()
  job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=generation||SessionManager.token()!=t)return@launch;origin=b;val wire=reviewedOwnerWire(b,t){active()&&token==t}
   val prof=wire.create(CurrentProfileApi::class.java).profile();if(n!=generation||!active())return@launch;if(prof.code()==401){m.value=CertificateUi(false,guest=true);return@launch};val p=prof.body()?.takeIf{prof.isSuccessful&&it.success&&it.data.valid()}?.data?:error("owner")
   val a=wire.create(TaxCertificateApi::class.java);val k="tax_proof_v1_"+contactDigest(b,p.id);val frozen=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(CertificatePending.serializer(),it)};require(frozen==null||frozen.valid()&&frozen.review.ownerId==p.id)
   val v=try{val r=a.read();r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(p.id,if(p.userType=="supplier")p.supplierProfile?.id else null)}?.data}catch(e:CancellationException){throw e}catch(_:Exception){null}
   if(n!=generation||!active())return@launch;api=a;register=wire.create(TaxRegisterApi::class.java);slot=k;m.value=CertificateUi(false,view=v,pending=frozen,issue=if(v==null)"read"else null);if(frozen!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation)m.value=CertificateUi(false,issue="read")}}}
 fun picked(uri:Uri?,requestedOwner:String){val s=m.value;val v=s.view?:return;val n=generation
  if(s.busy||s.receipt!=null||!active()||v.ownerId!=requestedOwner||!v.available||s.pending!=null&&!s.missing)return
  if(uri==null){m.value=s.copy(issue="cancel");return};if(uri.scheme!="content"){m.value=s.copy(issue="file");return}
  clearBytes();m.value=s.copy(busy=true,mime=null,size=0,width=0,height=0,issue=null);job=viewModelScope.launch{try{val r=withContext(Dispatchers.IO){
    val cr=ctx.contentResolver;val hint=cr.getType(uri);val bytes=cr.openInputStream(uri)?.use{readTaxImage(it,v.maxBytes)}?:error("invalid");try{val mime=evidenceMime(bytes)?:error("invalid");require(hint==null||hint in setOf("application/octet-stream","image/*")||hint==mime)
      val o=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(bytes,0,bytes.size,o);require(o.outWidth>0&&o.outHeight>0&&o.outWidth.toLong()*o.outHeight<=24_000_000)
      Triple(bytes,o.outWidth,o.outHeight)}catch(e:Exception){bytes.fill(0);throw e}}
    val bytes=r.first;if(n!=generation||!active()){bytes.fill(0);return@launch}
    if(s.pending!=null&&!s.pending.exact(bytes)){bytes.fill(0);m.value=s.copy(busy=false,size=0,mime=null,issue="different");return@launch}
    selected=bytes;m.value=s.copy(busy=false,size=bytes.size,mime=evidenceMime(bytes),width=r.second,height=r.third,issue=null)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation&&active())m.value=s.copy(busy=false,mime=null,size=0,issue="file")}}}
 fun discard(){val s=m.value;if(!s.busy&&s.pending==null){clearBytes();m.value=s.copy(mime=null,size=0,width=0,height=0,issue=null)}}
 fun submit(basis:TaxBasis){val s=m.value;val v=s.view?:return;val bytes=selected?:return;val a=api?:return;if(s.busy||!active()||!v.available||s.pending!=null&&!s.missing)return
  val f=s.pending?:CertificatePending.create(v,bytes)?:return;if(basis!=f.review.expected||!f.exact(bytes)){m.value=s.copy(issue="different");return};if(!save(f)){m.value=s.copy(issue="storage");return}
  val n=generation;val outbound=bytes.copyOf();m.value=s.copy(busy=true,pending=f,missing=false,issue=null);job=viewModelScope.launch{try{val r=a.submit(f,outbound);if(n!=generation||!active())return@launch;val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f)}?.data
   if(got!=null){accept(f,got,n);return@launch};val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
   if(r.code() in setOf(409,413,415,422)&&code in setOf("REVIEWED_TAX_CONTEXT_CHANGED","TAX_PROFILE_CHANGED","TAX_CERTIFICATE_CLOCK_REVIEW","TAX_CERTIFICATE_TOO_LARGE","TAX_CERTIFICATE_IMAGE_REQUIRED","TAX_CERTIFICATE_IMAGE_UNREADABLE")){
    if(save(null)){clearBytes();m.value=s.copy(busy=false,pending=null,mime=null,size=0,receipt=null,issue="review_again");return@launch}}
   lookup(a,f,n)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(active()&&n==generation)lookup(a,f,n)}finally{outbound.fill(0)}}}
 fun recover(){val s=m.value;val f=s.pending?:return;val a=api?:return;if(s.busy||!active())return;val n=generation;m.value=s.copy(busy=true);job=viewModelScope.launch{lookup(a,f,n)}}
 private suspend fun lookup(a:TaxCertificateApi,f:CertificatePending,n:Int){try{val r=a.original(f.key);if(n!=generation||!active())return;val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f)}?.data;if(got!=null){accept(f,got,n);return}
  val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull();m.value=m.value.copy(busy=false,missing=r.code()==404&&code=="TAX_CERTIFICATE_ORIGINAL_NOT_FOUND",issue="unknown")
 }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation&&active())m.value=m.value.copy(busy=false,missing=false,issue="unknown")}}
 private suspend fun accept(f:CertificatePending,ack:CertificateOriginal,n:Int){clearBytes();val d=try{val r=register?.detail(ack.documentId);r?.body()?.takeIf{r.isSuccessful&&it.success&&it.data.effects.safe()&&it.data.ownerId==f.review.ownerId&&it.data.supplierProfileId==f.review.supplierProfileId&&it.data.document.valid()&&it.data.document.id==ack.documentId}?.data?.document}catch(e:CancellationException){throw e}catch(_:Exception){null};if(n==generation&&active())m.value=m.value.copy(busy=false,receipt=ack,current=d,missing=false,mime=null,size=0,issue=if(d==null)"current"else null)}
 fun done(){if(!m.value.busy&&m.value.receipt!=null&&save(null))load()}
}
