package com.zylod.wholesale.ui.account
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import com.zylod.wholesale.ui.theme.persistReviewedLanguage
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import java.security.MessageDigest
import java.util.UUID

internal data class AppearanceUi(val busy:Boolean=false,val guest:Boolean=false,val remote:AccountAppearance?=null,val owner:String?=null,val issue:String?=null,val pending:FrozenAppearance?=null,val receipt:AppearanceOriginal?=null,val missing:Boolean=false)
internal class DeviceAppearanceViewModel(private val ctx:Context,val kind:AppearanceKind):ViewModel(){
 private val m=MutableStateFlow(AppearanceUi());val state=m.asStateFlow();private var gen=0;private var task:Job?=null;private var token:String?=null;private var origin="";private var api:AppearanceApi?=null;private var slot:String?=null
 fun active()=token!=null&&token==SessionManager.token()&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 private val prefs get()=ZylodApp.instance.securePrefs
 private fun store(f:FrozenAppearance?):Boolean{val key=slot?:return false;if(!active())return false;return runCatching{val e=prefs.edit();if(f==null)e.remove(key)else e.putString(key,ApiClient.json.encodeToString(FrozenAppearance.serializer(),f));e.commit()}.getOrDefault(false)}
 fun load(){
  val g=++gen;task?.cancel();token=SessionManager.token();origin="";api=null;slot=null
  val t=token?:run{m.value=AppearanceUi(guest=true);return};m.value=AppearanceUi(busy=true)
  task=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(g!=gen||SessionManager.token()!=t)return@launch;origin=b
   val h=reviewedOwnerWire(b,t){active()&&token==t};val r=h.create(CurrentProfileApi::class.java).profile();if(g!=gen||!active())return@launch
   if(r.code()==401){m.value=AppearanceUi(guest=true);return@launch};val owner=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:error("profile")
   val a=h.create(AppearanceApi::class.java);val current=a.readChoice(kind,owner)?:error("choice");if(g!=gen||!active())return@launch
   val slotId="appearance_v2_"+MessageDigest.getInstance("SHA-256").digest((b.length.toString()+":"+b+owner.length+":"+owner+kind.field).toByteArray()).joinToString(""){"%02x".format(it)}
   slot=slotId;val frozen=prefs.getString(slotId,null)?.let{ApiClient.json.decodeFromString(FrozenAppearance.serializer(),it)};require(frozen==null||frozen.cmd.ownerId==owner&&frozen.cmd.expected.valid(kind)&&kind.accepts(frozen.cmd.value))
   api=a;m.value=AppearanceUi(remote=current,owner=owner,pending=frozen);if(frozen!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen)m.value=AppearanceUi(issue="read")}}
 }
 fun sync(owner:String,reviewed:AccountAppearance,v:String){val s=m.value;if(!active()||s.busy||s.owner!=owner||s.remote!=reviewed||!kind.accepts(v)||s.pending!=null)return
  if(reviewed.explicit&&v==reviewed.value){m.value=s.copy(issue="already");return}
  file(FrozenAppearance(UUID.randomUUID().toString(),AppearanceReview(owner,reviewed,v)))}
 fun retry(){val s=m.value;if(!s.busy&&s.missing&&s.receipt==null)s.pending?.let(::file)}
 private fun file(f:FrozenAppearance){val a=api?:return;val s=m.value;val g=gen;if(!active()||s.busy||s.owner!=f.cmd.ownerId||!store(f)){if(active())m.value=s.copy(issue="storage");return}
  m.value=s.copy(busy=true,pending=f,issue=null,missing=false);task=viewModelScope.launch{try{val r=a.write(kind.field,f.key,f.cmd);if(g!=gen||!active())return@launch
    val got=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.takeIf{it.valid(kind,f.cmd)}
    if(got!=null){accepted(a,f,got,g);return@launch};val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
    if(r.code()==409&&code=="REVIEWED_APPEARANCE_CHANGED"){val fresh=a.readChoice(kind,f.cmd.ownerId);if(g!=gen||!active())return@launch;if(fresh!=null&&store(null)){m.value=AppearanceUi(owner=f.cmd.ownerId,remote=fresh,issue="changed");return@launch}}
    lookup(a,f,g)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen&&active())lookup(a,f,g)}}}
 fun recover(){val a=api?:return;val s=m.value;val f=s.pending?:return;if(!active()||s.busy)return;val g=gen;m.value=s.copy(busy=true);task=viewModelScope.launch{lookup(a,f,g)}}
 private suspend fun lookup(a:AppearanceApi,f:FrozenAppearance,g:Int){
  try{val r=a.original(kind.field,f.key);if(g!=gen||!active())return
   val got=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.takeIf{it.valid(kind,f.cmd)}
   if(got!=null){accepted(a,f,got,g);return};val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
   m.value=m.value.copy(busy=false,issue="unknown",missing=r.code()==404&&code=="APPEARANCE_FILING_NOT_FOUND")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen&&active())m.value=m.value.copy(busy=false,issue="unknown")}}
 private suspend fun accepted(a:AppearanceApi,f:FrozenAppearance,ack:AppearanceOriginal,g:Int){
  val live=try{a.readChoice(kind,f.cmd.ownerId)}catch(e:CancellationException){throw e}catch(_:Exception){null}
  if(g==gen&&active())m.value=AppearanceUi(remote=live,owner=f.cmd.ownerId,receipt=ack,pending=f,issue=if(live==null)"read"else null)
 }
 fun done(){val s=m.value;if(s.receipt!=null&&!s.busy&&active()&&store(null))load()}
 suspend fun applyDevice(v:String):Boolean=withContext(Dispatchers.IO){
   if(!kind.accepts(v))return@withContext false
   when(kind){AppearanceKind.LANGUAGE->persistReviewedLanguage(ctx,v);AppearanceKind.THEME->ThemeController.applyReviewed(ThemeController.fromWire(v))}
 }
}
