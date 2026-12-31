package com.zylod.wholesale.ui.profile
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import java.util.UUID

internal data class EditProfileUi(val busy:Boolean=true,val guest:Boolean=false,val profile:OwnerProfile?=null,val fields:IdentityFields?=null,val draft:Map<String,String> = emptyMap(),val review:EditIdentity?=null,val supplierAck:Boolean=false,val pending:Boolean=false,val conflict:Map<String,IdentityChange> = emptyMap(),val error:String?=null,val receipt:IdentityOriginal?=null)
internal class EditProfileViewModel(private val ctx:Context,private val focus:EditProfileFocus):ViewModel(){
 private val m=MutableStateFlow(EditProfileUi());val state=m.asStateFlow()
 private var gen=0;private var job:Job?=null;private var token:String?=null;private var base="";private var owner="";private var namespace="";private var key:String?=null;private var api:ReviewedIdentityApi?=null
 private val prefs=ctx.getSharedPreferences("owner_identity_original_v1",Context.MODE_PRIVATE)
 private companion object{val lock=Any()}
 fun active()=token!=null&&token==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun current(n:Int)=n==gen&&active()
 private suspend fun change(sc:String,old:String?,next:String?):Boolean=withContext(Dispatchers.IO){synchronized(lock){prefs.getString(sc,null)==old&&(if(next==null)prefs.edit().remove(sc)else prefs.edit().putString(sc,next)).commit()}}
 private fun code(res:retrofit2.Response<*>)=runCatching{Json.parseToJsonElement(res.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 fun load(){
  val n=++gen;job?.cancel();base="";owner="";namespace="";key=null;api=null;token=SessionManager.token();m.value=EditProfileUi()
  val t=token?:run{m.value=EditProfileUi(busy=false,guest=true);return}
  job=viewModelScope.launch{try{
   val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=gen||SessionManager.token()!=t)return@launch;base=b
   val h=reviewedOwnerWire(b,t){active()&&token==t};val r=h.create(CurrentProfileApi::class.java).profile()
   if(!current(n))return@launch;if(r.code()==401){m.value=EditProfileUi(busy=false,guest=true);return@launch}
   val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data?:error("profile");owner=p.id;namespace=checkoutAttemptScope(b,owner)
   val a=h.create(ReviewedIdentityApi::class.java);api=a;key=synchronized(lock){prefs.getString(namespace,null)};val k=key
   val cur=a.current();if(!current(n))return@launch
   val fields=cur.body()?.takeIf{cur.isSuccessful&&it.success&&it.data.valid()&&it.data.ownerId==p.id&&it.data.role==p.userType}?.data
   m.value=EditProfileUi(busy=false,profile=p,fields=fields,draft=fields?.draft(focus).orEmpty(),pending=k!=null,error=if(fields==null)if(cur.code() in setOf(403,409))"notEditable" else "read" else null)
   if(k!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==gen)m.value=EditProfileUi(busy=false,error="read")}}
 }
 fun edit(field:String,value:String){val s=m.value;val f=s.fields?:return
  if(!active()||s.busy||s.pending||s.review!=null||s.conflict.isNotEmpty()||field !in f.editable(focus)||value.length>160)return
  m.value=s.copy(draft=s.draft+(field to value),supplierAck=false,receipt=null,error=null)
 }
 fun acknowledge(v:Boolean){val s=m.value;if(active()&&!s.busy&&!s.pending&&s.fields?.companyChangeRequiresReview==true&&s.review==null)m.value=s.copy(supplierAck=v,error=null)}
 fun review(){val s=m.value;val f=s.fields?:return;if(!active()||s.busy||s.pending||s.conflict.isNotEmpty())return
  val intent=f.command(focus,s.draft,s.supplierAck);m.value=s.copy(review=intent,error=if(intent==null)"validation"else null,receipt=null)
 }
 fun backFromReview(){val s=m.value;if(!s.busy&&!s.pending)m.value=s.copy(review=null,error=null)}
 private suspend fun finish(n:Int,sc:String,k:String,v:IdentityOriginal,p:OwnerProfile?){
  val ok=change(sc,k,null);if(!current(n))return;if(!ok){m.value=m.value.copy(busy=false,pending=true,error="disk");return};key=null
  val fresh=try{api?.current()?.let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()&&it.data.ownerId==owner}?.data}}catch(e:CancellationException){throw e}catch(_:Exception){null}
  if(current(n))m.value=EditProfileUi(busy=false,profile=p,fields=fresh,draft=fresh?.draft(focus).orEmpty(),receipt=v,error=if(fresh==null)"read" else null)
 }
 fun submit(){val s=m.value;val v=s.review?:return;val a=api?:return;val n=gen;val sc=namespace
  if(!current(n)||s.busy||s.pending||key!=null||s.fields?.command(focus,s.draft,s.supplierAck)!=v||owner!=v.ownerId)return
  val k=UUID.randomUUID().toString();m.value=s.copy(busy=true)
  job=viewModelScope.launch{try{
   if(!change(sc,null,k)){if(current(n))load();return@launch};if(!current(n))return@launch;key=k
   val r=try{a.edit(k,v)}catch(e:CancellationException){throw e}catch(_:Exception){null}
   if(!current(n))return@launch;val receipt=r?.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,v)}?.data
   if(receipt!=null){finish(n,sc,k,receipt,s.profile);return@launch}
   val reason=r?.let{code(it)}
   if(reason in setOf("REVIEWED_IDENTITY_CHANGED","FIELD_NOT_EDITABLE_FOR_ROLE","INVALID_REVIEWED_FIELD","REVIEW_SUPPLIER_VERIFICATION_EFFECT","NO_CHANGED_FIELDS")){
      val ok=change(sc,k,null);if(!current(n))return@launch;if(!ok){m.value=s.copy(busy=false,pending=true,error="disk");return@launch};key=null
      if(reason=="REVIEWED_IDENTITY_CHANGED"){
         // Keep exactly what the buyer typed. Never silently rebase a write onto changed identity values.
         m.value=s.copy(busy=false,review=null,conflict=v.changes,supplierAck=false,error="conflict");readConflict()
      }else m.value=s.copy(busy=false,review=null,supplierAck=false,error="validation");return@launch
   }
   m.value=s.copy(busy=false,pending=true,error="pending");recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current(n))m.value=s.copy(busy=false,pending=key!=null,error=if(key!=null)"pending" else "disk")}}
 }
 fun readConflict(){val s=m.value;val a=api?:return;val n=gen;if(!current(n)||s.busy||s.pending||s.conflict.isEmpty())return;m.value=s.copy(busy=true)
  job=viewModelScope.launch{try{val r=a.current();if(!current(n))return@launch
   val f=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()&&it.data.ownerId==owner}?.data?:error("read")
   val kept=f.draft(focus).toMutableMap();s.conflict.forEach{(name,change)->if(name in kept)kept[name]=change.value.orEmpty()}
   m.value=s.copy(busy=false,fields=f,draft=kept,error="conflictReviewed")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current(n))m.value=s.copy(busy=false,error="conflictRead")}}
 }
 fun acknowledgeCurrent(){val s=m.value;if(active()&&!s.busy&&!s.pending&&s.error=="conflictReviewed")m.value=s.copy(conflict=emptyMap(),review=null,error=null,supplierAck=false)}
 fun recover(){val s=m.value;val a=api?:return;val k=key?:return;val sc=namespace;val n=gen;if(!current(n)||s.busy||!s.pending)return;m.value=s.copy(busy=true)
  job=viewModelScope.launch{try{val r=a.original(k);if(!current(n))return@launch;val v=r.body()?.takeIf{r.code()==200&&it.success&&it.data.valid(owner)}?.data
    if(v!=null)finish(n,sc,k,v,s.profile)else m.value=s.copy(busy=false,error=if(r.code()==404&&code(r)=="IDENTITY_FILING_NOT_FOUND")"notYet" else "pending")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current(n))m.value=s.copy(busy=false,error="pending")}}
 }
 fun abandonMissing(){val n=gen;val s=m.value;val k=key?:return;val sc=namespace;if(!current(n)||s.busy||!s.pending||s.error!="notYet")return;m.value=s.copy(busy=true)
  job=viewModelScope.launch{val ok=change(sc,k,null);if(current(n)){if(ok)load()else m.value=s.copy(error="disk")}}
 }
}
