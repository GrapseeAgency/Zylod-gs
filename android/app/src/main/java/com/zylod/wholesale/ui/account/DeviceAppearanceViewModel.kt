package com.zylod.wholesale.ui.account
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import com.zylod.wholesale.ui.theme.persistReviewedLanguage
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class AppearanceUi(val busy:Boolean=false,val guest:Boolean=false,val remote:AccountAppearance?=null,val owner:String?=null,val issue:String?=null,val synced:Boolean=false)
internal class DeviceAppearanceViewModel(private val ctx:Context,val kind:AppearanceKind):ViewModel(){
 private val m=MutableStateFlow(AppearanceUi());val state=m.asStateFlow();private var gen=0;private var task:Job?=null;private var token:String?=null;private var origin="";private var api:AppearanceApi?=null
 fun active()=token!=null&&token==SessionManager.token()&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 fun load(){
  val g=++gen;task?.cancel();token=SessionManager.token();origin="";api=null
  val t=token?:run{m.value=AppearanceUi(guest=true);return};m.value=AppearanceUi(busy=true)
  task=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(g!=gen||SessionManager.token()!=t)return@launch;origin=b
   val h=reviewedOwnerWire(b,t){active()&&token==t};val r=h.create(CurrentProfileApi::class.java).profile();if(g!=gen||!active())return@launch
   if(r.code()==401){m.value=AppearanceUi(guest=true);return@launch};val owner=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:error("profile")
   val a=h.create(AppearanceApi::class.java);api=a;val choice=a.readChoice(kind)?:error("read");if(g==gen&&active())m.value=AppearanceUi(remote=choice,owner=owner)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen)m.value=AppearanceUi(issue="read")}}
 }
 /** This write deliberately replaces just the selected appearance setting, never another field.
  * Last confirmed value is not evidence of the source of a historical default. */
 fun sync(owner:String,reviewed:AccountAppearance,v:String){
  val g=gen;val s=m.value;val a=api?:return;if(!active()||s.busy||s.owner!=owner||s.remote!=reviewed||!kind.accepts(v))return
  m.value=s.copy(busy=true,issue=null,synced=false);task=viewModelScope.launch{try{
    val fresh=a.readChoice(kind)?:error("read");if(g!=gen||!active())return@launch
    if(fresh!=reviewed){m.value=s.copy(remote=fresh,issue="changed");return@launch}
    if(fresh.value==v&&fresh.settingsRowExists){m.value=s.copy(issue="already");return@launch}
    val ack=try{a.writeChoice(kind,v)}catch(e:CancellationException){throw e}catch(_:Exception){null}
    if(g!=gen||!active())return@launch;if(ack!=null){m.value=s.copy(remote=ack,synced=true,issue=null);return@launch}
    val read=try{a.readChoice(kind)}catch(e:CancellationException){throw e}catch(_:Exception){null}
    if(g==gen&&active())m.value=s.copy(remote=read,issue=if(read?.value==v)"seen"else "unknown")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen&&active())m.value=s.copy(issue="read")}}
 }
 suspend fun applyDevice(v:String):Boolean=withContext(Dispatchers.IO){
   if(!kind.accepts(v))return@withContext false
   when(kind){AppearanceKind.LANGUAGE->persistReviewedLanguage(ctx,v);AppearanceKind.THEME->ThemeController.applyReviewed(ThemeController.fromWire(v))}
 }
}
