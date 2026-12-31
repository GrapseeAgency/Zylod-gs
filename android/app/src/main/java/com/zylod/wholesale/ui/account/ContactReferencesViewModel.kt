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

internal data class ContactUi(val busy:Boolean=true,val guest:Boolean=false,val owner:OwnerProfile?=null,val refs:ContactRefs?=null,val pending:PendingReference?=null,val original:ContactFiling?=null,val missing:Boolean=false,val issue:String?=null)
internal class ContactReferencesViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ContactUi());val state=m.asStateFlow();private var epoch=0;private var job:Job?=null;private var auth:String?=null;private var origin="";private var slot:String?=null;private var api:ContactRefApi?=null
 fun active()=auth!=null&&SessionManager.token()==auth&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 private fun save(f:PendingReference?):Boolean{val k=slot?:return false;if(!active())return false;return runCatching{val e=ZylodApp.instance.securePrefs.edit();if(f==null)e.remove(k)else e.putString(k,ApiClient.json.encodeToString(PendingReference.serializer(),f));e.commit()}.getOrDefault(false)}
 private suspend fun current(a:ContactRefApi,id:String)=a.read().let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(id)}?.data}
 fun load(){val n=++epoch;job?.cancel();auth=SessionManager.token();origin="";slot=null;api=null;val t=auth?:run{m.value=ContactUi(false,guest=true);return};m.value=ContactUi()
  job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=epoch||SessionManager.token()!=t)return@launch;origin=b
   val wire=reviewedOwnerWire(b,t){active()&&auth==t};val r=wire.create(CurrentProfileApi::class.java).profile();if(n!=epoch||!active())return@launch;if(r.code()==401){m.value=ContactUi(false,guest=true);return@launch}
   val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data?:error("owner");val a=wire.create(ContactRefApi::class.java)
   val k="owner_contact_refs_v1_"+contactDigest(b,p.id);val f=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(PendingReference.serializer(),it)}
   require(f==null||f.valid()&&f.ownerId==p.id);val refs=try{current(a,p.id)}catch(e:CancellationException){throw e}catch(_:Exception){null};if(n!=epoch||!active())return@launch;slot=k;api=a
   m.value=ContactUi(false,owner=p,refs=refs,pending=f,issue=if(refs==null)"read"else null);if(f!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch)m.value=ContactUi(false,issue="read")}}}
 fun add(basis:ContactBasis,provider:String,raw:String){val s=m.value;val v=s.refs?:return;val value=raw.trim();if(s.busy||s.pending!=null||basis!=v.basis||!v.canAdd(provider,value)||!active())return;val key=UUID.randomUUID().toString()
  file(PendingReference(key,v.ownerId,basis,"add",provider,digest=contactDigest(key,value)),value)}
 fun remove(basis:ContactBasis,id:String){val s=m.value;val v=s.refs?:return;val row=v.selected(id)?:return;if(s.busy||s.pending!=null||basis!=v.basis||!active())return
  file(PendingReference(UUID.randomUUID().toString(),v.ownerId,basis,"remove",row.provider,id))}
 fun retry(value:String?){val s=m.value;val p=s.pending?:return;if(s.missing&&s.original==null&&!s.busy)file(p,value?.trim())}
 private fun file(p:PendingReference,value:String?=null){val a=api?:return;val s=m.value;val cmd=p.body(value)?:return;if(s.busy||!active()||p.ownerId!=s.owner?.id)return;if(!save(p)){m.value=s.copy(issue="storage");return}
  val n=epoch;m.value=s.copy(busy=true,pending=p,missing=false,issue=null);job=viewModelScope.launch{try{val r=a.file(p.key,cmd);if(n!=epoch||!active())return@launch
   val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(p)}?.data;if(got!=null){accept(a,p,got,n);return@launch}
   val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
   if(r.code() in setOf(404,409)&&code in setOf("REVIEWED_CONTACTS_CHANGED","CONTACT_STORAGE_UNREADABLE","CONTACT_LIMIT_REACHED","CONTACT_ALREADY_SAVED","CONTACT_NOT_FOUND","AMBIGUOUS_CONTACT_ENTRY")){
    val v=current(a,p.ownerId);if(n!=epoch||!active())return@launch;if(v!=null&&save(null)){m.value=s.copy(busy=false,refs=v,pending=null,original=null,missing=false,issue="changed");return@launch}}
   lookup(a,p,n)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch&&active())lookup(a,p,n)}}}
 fun recover(){val s=m.value;val p=s.pending?:return;val a=api?:return;if(s.busy||!active())return;val n=epoch;m.value=s.copy(busy=true);job=viewModelScope.launch{lookup(a,p,n)}}
 private suspend fun lookup(a:ContactRefApi,p:PendingReference,n:Int){try{val r=a.original(p.key);if(n!=epoch||!active())return;val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(p)}?.data
  if(got!=null){accept(a,p,got,n);return};val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull();m.value=m.value.copy(busy=false,missing=r.code()==404&&code=="CONTACT_ORIGINAL_NOT_FOUND",issue="unknown")
 }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch&&active())m.value=m.value.copy(busy=false,issue="unknown",missing=false)}}
 private suspend fun accept(a:ContactRefApi,p:PendingReference,receipt:ContactFiling,n:Int){val live=try{current(a,p.ownerId)}catch(e:CancellationException){throw e}catch(_:Exception){null}
  if(n==epoch&&active())m.value=m.value.copy(busy=false,refs=live,original=receipt,missing=false,issue=if(live==null)"read"else null)}
 fun done(){if(!m.value.busy&&m.value.original!=null&&save(null))load()}
}
