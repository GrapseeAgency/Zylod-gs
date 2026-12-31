package com.zylod.wholesale.ui.account
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import java.security.MessageDigest
import java.util.UUID

@Serializable internal data class FrozenNotice(val key:String,val cmd:NoticeCommand)
internal data class NoticeUi(val busy:Boolean=true,val guest:Boolean=false,val view:NoticeView?=null,val changes:Map<String,NoticeChange> = emptyMap(),val pending:FrozenNotice?=null,val receipt:NoticeReceipt?=null,val issue:String?=null,val stale:Boolean=false,val missing:Boolean=false)
internal class NotificationPreferencesViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(NoticeUi());val state=m.asStateFlow();private var seq=0;private var job:Job?=null;private var t:String?=null;private var base="";private var slot:String?=null;private var svc:NoticeApi?=null
 private fun active()=t!=null&&t==SessionManager.token()&&base.isNotEmpty()&&ServerConfig.cached(ctx)?.trimEnd('/')==base
 private val prefs get()=ZylodApp.instance.securePrefs
 private fun store(f:FrozenNotice?):Boolean{val k=slot?:return false;if(!active())return false;return runCatching{val e=prefs.edit();if(f==null)e.remove(k)else e.putString(k,ApiClient.json.encodeToString(FrozenNotice.serializer(),f));e.commit()}.getOrDefault(false)}
 fun load(force:Boolean=false){
  if(!force&&active()&&m.value.view!=null)return
  val n=++seq;job?.cancel();val token=SessionManager.token();t=token;svc=null;slot=null;base="";m.value=NoticeUi()
  if(token==null){m.value=NoticeUi(busy=false,guest=true);return}
  job=viewModelScope.launch{try{
   val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=seq||SessionManager.token()!=token)return@launch;base=b
   val h=reviewedOwnerWire(b,token){active()&&t==token};val p=h.create(CurrentProfileApi::class.java).profile()
   if(n!=seq||!active())return@launch;if(p.code()==401){m.value=NoticeUi(busy=false,guest=true);return@launch}
   val owner=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:error("profile");val a=h.create(NoticeApi::class.java)
   val v=read(a,owner)?:error("view");if(n!=seq||!active())return@launch
   val k="notice_092_"+MessageDigest.getInstance("SHA-256").digest((b.length.toString()+":"+b+owner).toByteArray()).joinToString(""){"%02x".format(it)}
   val f=prefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenNotice.serializer(),it)};require(f==null||f.cmd.ownerId==owner&&noticeCommand(owner,f.cmd.changes)==f.cmd)
   slot=k;svc=a;m.value=NoticeUi(busy=false,view=v,pending=f);if(f!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq)m.value=NoticeUi(busy=false,issue="read")}}
 }
 private suspend fun read(a:NoticeApi,who:String):NoticeView?{val r=a.read();return r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.takeIf{it.valid(who)}}
 fun change(k:String,v:JsonElement){
  val s=m.value;val base=s.view?.fields?.get(k)?:return;if(!active()||s.busy||s.pending!=null||s.receipt!=null||s.stale)return
  val map=s.changes.toMutableMap();val original=map[k]?.expected?:base
  if(original.value==v&&original.source=="owner_reviewed")map.remove(k)else map[k]=NoticeChange(original,v)
  m.value=s.copy(changes=map,issue=null)
 }
 fun discard(k:String){val s=m.value;if(!active()||s.busy||s.pending!=null||s.receipt!=null)return;m.value=s.copy(changes=s.changes-k)}
 fun rebase(){val s=m.value;val v=s.view?:return;if(!s.stale||s.busy||!active()||s.pending!=null)return
  m.value=s.copy(stale=false,issue=null,changes=s.changes.mapValues{(k,c)->c.copy(expected=v.fields.getValue(k))})}
 fun save(retry:Boolean=false){
  val s=m.value;val a=svc?:return;val v=s.view?:return;val n=seq;if(!active()||s.busy||s.stale||s.receipt!=null)return
  val f=if(retry)s.pending?.takeIf{s.missing}?:return else {if(s.pending!=null)return;val c=noticeCommand(v.ownerId,s.changes)?:return;FrozenNotice(UUID.randomUUID().toString(),c)}
  if(!store(f)){m.value=s.copy(issue="storage");return};m.value=s.copy(busy=true,pending=f,missing=false,issue=null)
  job=viewModelScope.launch{try{val r=a.file(f.key,f.cmd);if(n!=seq||!active())return@launch
   val receipt=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.takeIf{it.valid(v.ownerId,f.cmd)}
   if(receipt!=null){show(a,v,f,receipt,n);return@launch}
   val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
   if(r.code()==409&&code=="REVIEWED_PREFERENCES_CHANGED"||r.code()==422){
    val fresh=read(a,v.ownerId);if(n!=seq||!active())return@launch
    if(fresh!=null&&store(null)){m.value=NoticeUi(busy=false,view=fresh,changes=f.cmd.changes,issue=if(r.code()==409)"stale"else "invalid",stale=r.code()==409);return@launch}
   }
   lookup(a,v,f,n)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq&&active())lookup(a,v,f,n)}}
 }
 fun recover(){val s=m.value;val v=s.view?:return;val f=s.pending?:return;val a=svc?:return;if(s.busy||!active())return;val n=seq
  m.value=s.copy(busy=true,issue=null);job=viewModelScope.launch{lookup(a,v,f,n)}}
 private suspend fun lookup(a:NoticeApi,v:NoticeView,f:FrozenNotice,n:Int){
  try{val r=a.original(f.key);if(n!=seq||!active())return;val got=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.takeIf{it.valid(v.ownerId,f.cmd)}
   if(got!=null){show(a,v,f,got,n);return};val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
   m.value=m.value.copy(busy=false,issue="unknown",missing=r.code()==404&&code=="PREFERENCE_FILING_NOT_FOUND")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq&&active())m.value=m.value.copy(busy=false,issue="unknown",missing=false)}
 }
 private suspend fun show(a:NoticeApi,v:NoticeView,f:FrozenNotice,got:NoticeReceipt,n:Int){
  val live=try{read(a,v.ownerId)}catch(e:CancellationException){throw e}catch(_:Exception){null}
  if(n==seq&&active())m.value=NoticeUi(busy=false,view=live?:v,pending=f,receipt=got,issue=if(live==null)"current_unknown"else null)
 }
 fun done(){val s=m.value;if(!active()||s.busy||s.receipt==null||!store(null))return;load(true)}
}
