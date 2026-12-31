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
import kotlinx.serialization.json.*
import java.security.MessageDigest
import java.util.UUID

internal data class DisplayUi(val busy:Boolean=true,val guest:Boolean=false,val view:DisplayPrivacy?=null,val frozen:FrozenDisplay?=null,val receipt:RecordedDisplayChoice?=null,val missing:Boolean=false,val issue:String?=null)
internal class DisplayPrivacyViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(DisplayUi());val state=m.asStateFlow();private var epoch=0;private var job:Job?=null;private var auth:String?=null;private var origin="";private var slot:String?=null;private var api:DisplayPrivacyApi?=null
 fun active()=auth!=null&&SessionManager.token()==auth&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 private fun persist(f:FrozenDisplay?):Boolean{val k=slot?:return false;if(!active())return false;return runCatching{val edit=ZylodApp.instance.securePrefs.edit();if(f==null)edit.remove(k)else edit.putString(k,ApiClient.json.encodeToString(FrozenDisplay.serializer(),f));edit.commit()}.getOrDefault(false)}
 private suspend fun current(a:DisplayPrivacyApi,id:String)=a.read().let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(id)}?.data}
 fun load(){val n=++epoch;job?.cancel();auth=SessionManager.token();origin="";slot=null;api=null;val t=auth?:run{m.value=DisplayUi(false,guest=true);return};m.value=DisplayUi()
  job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=epoch||SessionManager.token()!=t)return@launch;origin=b;val wire=reviewedOwnerWire(b,t){active()&&auth==t}
   val p=wire.create(CurrentProfileApi::class.java).profile();if(n!=epoch||!active())return@launch;if(p.code()==401){m.value=DisplayUi(false,guest=true);return@launch};val owner=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:error("owner")
   val a=wire.create(DisplayPrivacyApi::class.java);val view=current(a,owner)?:error("view");if(n!=epoch||!active())return@launch
   val k="display_privacy_v1_"+MessageDigest.getInstance("SHA-256").digest((b.length.toString()+":"+b+owner).toByteArray()).joinToString(""){"%02x".format(it)}
   val f=ZylodApp.instance.securePrefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenDisplay.serializer(),it)};require(f==null||f.cmd.ownerId==owner&&f.cmd.valid());slot=k;api=a;m.value=DisplayUi(false,view=view,frozen=f);if(f!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch)m.value=DisplayUi(false,issue="read")}}}
 fun submit(cmd:DisplayCmd){val s=m.value;val v=s.view?:return;if(s.busy||s.frozen!=null||!active()||!cmd.valid()||cmd.ownerId!=v.ownerId||cmd.expected!=v.fields[cmd.field])return
  write(FrozenDisplay(UUID.randomUUID().toString(),cmd))}
 fun retry(){val s=m.value;if(!s.busy&&s.missing&&s.receipt==null)s.frozen?.let(::write)}
 private fun write(f:FrozenDisplay){val s=m.value;val a=api?:return;val n=epoch;if(!active()||s.busy||s.view?.ownerId!=f.cmd.ownerId)return;if(!persist(f)){m.value=s.copy(issue="storage");return}
  m.value=s.copy(busy=true,frozen=f,missing=false,issue=null);job=viewModelScope.launch{try{val r=a.file(f.key,f.cmd);if(n!=epoch||!active())return@launch
   val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f.cmd)}?.data;if(got!=null){accept(a,f,got,n);return@launch}
   val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
   if(r.code()==409&&code=="REVIEWED_DISPLAY_PRIVACY_CHANGED"){val live=current(a,f.cmd.ownerId);if(n!=epoch||!active())return@launch;if(live!=null&&persist(null)){m.value=DisplayUi(false,view=live,issue="changed");return@launch}}
   lookup(a,f,n)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch&&active())lookup(a,f,n)}}}
 fun recover(){val s=m.value;val a=api?:return;val f=s.frozen?:return;if(s.busy||!active())return;val n=epoch;m.value=s.copy(busy=true);job=viewModelScope.launch{lookup(a,f,n)}}
 private suspend fun lookup(a:DisplayPrivacyApi,f:FrozenDisplay,n:Int){try{val r=a.original(f.key);if(n!=epoch||!active())return;val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f.cmd)}?.data
  if(got!=null){accept(a,f,got,n);return};val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
  m.value=m.value.copy(busy=false,issue="unknown",missing=r.code()==404&&code=="DISPLAY_PRIVACY_ORIGINAL_NOT_FOUND")
 }catch(e:CancellationException){throw e}catch(_:Exception){if(n==epoch&&active())m.value=m.value.copy(busy=false,issue="unknown",missing=false)}}
 private suspend fun accept(a:DisplayPrivacyApi,f:FrozenDisplay,ack:RecordedDisplayChoice,n:Int){
  val live=try{current(a,f.cmd.ownerId)}catch(e:CancellationException){throw e}catch(_:Exception){null}
  if(n==epoch&&active())m.value=m.value.copy(busy=false,receipt=ack,view=live?:m.value.view,issue=if(live==null)"current_unavailable"else null)
 }
 fun done(){if(!m.value.busy&&m.value.receipt!=null&&persist(null))load()}
}
