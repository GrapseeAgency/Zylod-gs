package com.zylod.wholesale.ui.seller

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class VerifiedConsoleUi(val owner:String?=null,val view:String="overview",val id:String?=null,val overview:VerifiedConsole?=null,val listing:ConsoleRegister?=null,
 val rows:List<ConsoleRow> = emptyList(),val next:String?=null,val busy:Boolean=true,val problem:String?=null,val approval:String?=null)
internal class VerifiedConsoleViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(VerifiedConsoleUi());val state=m.asStateFlow()
 private var serial=0;private var op:Job?=null;private var token:String?=null;private var origin="";private var api:VerifiedConsoleApi?=null
 fun live()=token!=null&&SessionManager.token()==token&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 private fun current(i:Int)=serial==i&&live()
 fun leave(){serial++;op?.cancel();token=null;origin="";api=null;m.value=VerifiedConsoleUi()}
 private fun missing(code:Int,body:String?=null){val e=runCatching{ApiClient.json.parseToJsonElement(body.orEmpty()).jsonObject}.getOrNull()
    val why=when(code){401->"login";403->when(e?.get("code")?.jsonPrimitive?.contentOrNull){"SUPPLIER_ROLE_REQUIRED"->"role";"SUPPLIER_PROFILE_REQUIRED"->"profile";"SUPPLIER_APPROVAL_REQUIRED"->"approval";else->"denied"};404->"missing";429->"throttle";else->"read"}
    val status=e?.get("verificationStatus")?.jsonPrimitive?.contentOrNull?.takeIf{it in setOf("pending","under_review","rejected","suspended")}
    m.value=m.value.copy(busy=false,problem=why,approval=status,overview=null,listing=null,rows=emptyList(),next=null)
 }
 fun enter(view:String,selected:String?){
    leave();m.value=VerifiedConsoleUi(view=view,id=selected)
    if(view !in setOf("overview","actions","summary","alerts","notices")||selected!=null&&(view !in setOf("alerts","notices")||selected.isBlank()||selected.length>190)){m.value=m.value.copy(busy=false,problem="scope");return}
    val t=SessionManager.token()?:run{missing(401);return};val i=serial;token=t
    op=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(serial!=i||SessionManager.token()!=t)return@launch;origin=b
       val w=reviewedOwnerWire(b,t){current(i)};val rr=w.create(CurrentProfileApi::class.java).profile();if(!current(i))return@launch
       val o=rr.body()?.takeIf{rr.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:run{missing(rr.code());return@launch}
       api=w.create(VerifiedConsoleApi::class.java);m.value=m.value.copy(owner=o);load(i,false)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(serial==i)missing(0)}}
 }
 private suspend fun load(i:Int,more:Boolean){
   val n=api?:return;val s=m.value;val o=s.owner?:return
   if(s.view !in setOf("alerts","notices")){
      val r=n.overview();if(!current(i))return;val snap=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o)}?.data
      if(snap==null){missing(r.code(),r.errorBody()?.string());return};m.value=s.copy(overview=snap,busy=false,problem=null);return
   }
   val after=if(more)s.next?:return else null
   val r=n.register(s.view,if(s.id==null)20 else null,after,s.id);if(!current(i))return
   val list=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,s.view,s.id)&&(after==null||it.data.next!=after)&&(!more||it.data.supplier.id==s.listing?.supplier?.id)}?.data
   if(list==null){missing(r.code(),r.errorBody()?.string());return};m.value=s.copy(listing=list,rows=((if(more)s.rows else emptyList())+list.rows).distinctBy{it.id},next=list.next,busy=false,problem=null)
 }
 fun more(){val s=m.value;if(!live()||s.busy||s.next==null||s.id!=null)return;val i=serial;m.value=s.copy(busy=true);op=viewModelScope.launch{try{load(i,true)}catch(e:CancellationException){throw e}catch(_:Exception){if(current(i))missing(0)}}}
}
