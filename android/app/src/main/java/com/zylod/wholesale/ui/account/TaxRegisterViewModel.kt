package com.zylod.wholesale.ui.account
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import java.util.UUID
import retrofit2.Response

private fun taxError(r:Response<*>)=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
internal data class TaxUi(val busy:Boolean=true,val guest:Boolean=false,val owner:OwnerProfile?=null,val view:TaxCatalog?=null,val docs:List<TaxDoc> = emptyList(),val cursor:String?=null,val detail:TaxDoc?=null,val pending:TaxPending?=null,val receipt:TaxFiling?=null,val missing:Boolean=false,val issue:String?=null)
internal class TaxRegisterViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(TaxUi());val state=m.asStateFlow();private var epoch=0;private var job:Job?=null;private var auth:String?=null;private var origin="";private var slot:String?=null;private var api:TaxRegisterApi?=null
 fun active()=auth!=null&&SessionManager.token()==auth&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 private fun save(p:TaxPending?):Boolean{val k=slot?:return false;if(!active())return false;return runCatching{val e=ZylodApp.instance.securePrefs.edit();if(p==null)e.remove(k)else e.putString(k,ApiClient.json.encodeToString(TaxPending.serializer(),p));e.commit()}.getOrDefault(false)}
 private suspend fun live(a:TaxRegisterApi,p:OwnerProfile)=a.read().let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(p.id,p.userType,p.supplierProfile?.id.takeIf{p.userType=="supplier"})}?.data}
 fun load(){val n=++epoch;job?.cancel();auth=SessionManager.token();origin="";slot=null;api=null;val t=auth?:run{m.value=TaxUi(false,guest=true);return};m.value=TaxUi()
  job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=epoch||SessionManager.token()!=t)return@launch;origin=b
   val wire=reviewedOwnerWire(b,t){active()&&auth==t};val r=wire.create(CurrentProfileApi::class.java).profile();if(n!=epoch||!active())return@launch;if(r.code()==401){m.value=TaxUi(false,guest=true);return@launch}
   val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data?:error("owner");if(p.userType !in setOf("buyer","supplier")){m.value=TaxUi(false,owner=p,issue="role");return@launch}
   val a=wire.create(TaxRegisterApi::class.java);val k="tax_reference_v1_"+contactDigest(b,p.id);val f=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(TaxPending.serializer(),it)};require(f==null||f.valid()&&f.ownerId==p.id)
   val v=try{live(a,p)}catch(e:CancellationException){throw e}catch(_:Exception){null};if(n!=epoch||!active())return@launch;slot=k;api=a
   m.value=TaxUi(false,owner=p,view=v,docs=v?.documents.orEmpty(),cursor=v?.nextCursor,pending=f,issue=if(v==null)"read"else null);if(f!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch)m.value=TaxUi(false,issue="read")}}}
 fun more(){val s=m.value;val v=s.view?:return;val c=s.cursor?:return;val a=api?:return;val n=epoch;if(s.busy||s.pending!=null||!active())return;m.value=s.copy(busy=true,issue=null)
  job=viewModelScope.launch{try{val r=a.docs(c);if(n!=epoch||!active())return@launch;val page=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(v)&&it.data.nextCursor!=c}?.data?:error("page");m.value=s.copy(busy=false,docs=(s.docs+page.documents).distinctBy{it.id},cursor=page.nextCursor,issue=null)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch&&active())m.value=s.copy(busy=false,issue="page")}}}
 fun select(id:String){val s=m.value;val v=s.view?:return;val a=api?:return;val n=epoch;if(s.busy||s.pending!=null||s.docs.none{it.id==id}||!active())return;m.value=s.copy(busy=true,detail=null,issue=null)
  job=viewModelScope.launch{try{val r=a.detail(id);if(n!=epoch||!active())return@launch;val row=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(v,id)}?.data?.document;m.value=s.copy(busy=false,detail=row,issue=if(row==null)"doc"else null)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch&&active())m.value=s.copy(busy=false,detail=null,issue="doc")}}}
 fun submit(basis:TaxBasis,raw:String){val s=m.value;val v=s.view?:return;val pid=v.supplierProfileId?:return;val value=normalizeTin(raw)?:return;if(s.busy||s.pending!=null||!v.canAmend||v.basis!=basis||!active())return;val k=UUID.randomUUID().toString()
  val local=TaxPendingDeviceKey.mark(k,value,true)?:run{m.value=s.copy(issue="storage");return};val f=TaxPending(k,v.ownerId,pid,basis,"••••"+value.takeLast(4),local);file(f,value)}
 fun retry(raw:String){val s=m.value;val f=s.pending?:return;if(!s.busy&&s.missing&&s.receipt==null)file(f,raw)}
 private fun file(f:TaxPending,raw:String){val s=m.value;val a=api?:return;if(s.busy||!active()||f.ownerId!=s.owner?.id)return;val c=f.exact(raw,TaxPendingDeviceKey.mark(f.key,raw,false))?:run{m.value=s.copy(issue="mismatch");return};if(!save(f)){m.value=s.copy(issue="storage");return}
  val n=epoch;m.value=s.copy(busy=true,pending=f,missing=false,issue=null);job=viewModelScope.launch{try{val r=a.amend(f.key,c);if(n!=epoch||!active())return@launch
   val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f)}?.data;if(got!=null){accept(a,f,got,n);return@launch}
   val code=taxError(r);if(r.code() in setOf(409,422)&&code in setOf("REVIEWED_TAX_CONTEXT_CHANGED","TAX_PROFILE_CHANGED","TAX_VALUE_UNCHANGED","TAX_FORMAT_12_DIGITS")){
    val current=live(a,s.owner);if(n!=epoch||!active())return@launch;if(current!=null&&save(null)){m.value=TaxUi(false,owner=s.owner,view=current,docs=current.documents,cursor=current.nextCursor,issue=if(code=="TAX_VALUE_UNCHANGED")"unchanged"else "changed");return@launch}}
   lookup(a,f,n)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch&&active())lookup(a,f,n)}}}
 fun recover(){val s=m.value;val f=s.pending?:return;val a=api?:return;if(s.busy||!active())return;val n=epoch;m.value=s.copy(busy=true);job=viewModelScope.launch{lookup(a,f,n)}}
 private suspend fun lookup(a:TaxRegisterApi,f:TaxPending,n:Int){try{val r=a.original(f.key);if(n!=epoch||!active())return;val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f)}?.data
  if(got!=null){accept(a,f,got,n);return};m.value=m.value.copy(busy=false,missing=r.code()==404&&taxError(r)=="TAX_ORIGINAL_NOT_FOUND",issue="unknown")
 }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch&&active())m.value=m.value.copy(busy=false,missing=false,issue="unknown")}}
 private suspend fun accept(a:TaxRegisterApi,f:TaxPending,got:TaxFiling,n:Int){val owner=m.value.owner?:return;if(owner.id!=f.ownerId)return;val v=try{live(a,owner)}catch(e:CancellationException){throw e}catch(_:Exception){null}
  if(n==epoch&&active())m.value=m.value.copy(busy=false,view=v,docs=v?.documents.orEmpty(),cursor=v?.nextCursor,detail=null,receipt=got,missing=false,issue=if(v==null)"read"else null)}
 fun prepareSupport(id:String):String?{val s=m.value;val p=s.owner?:return null;val d=s.detail?.takeIf{it.id==id}?:return null;val t=auth?:return null;if(!active()||s.busy||s.pending!=null)return null;return TaxSupportHandoff.prepare(d,p,origin,t)}
 fun done(){if(!m.value.busy&&m.value.receipt!=null&&save(null))load()}
}
