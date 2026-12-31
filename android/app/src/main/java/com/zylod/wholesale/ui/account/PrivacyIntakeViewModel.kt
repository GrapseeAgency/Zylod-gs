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

internal data class IntakeUi(val loading:Boolean=true,val guest:Boolean=false,val view:RightsView?=null,val pending:FrozenRights?=null,val original:PrivacyFiling?=null,val missing:Boolean=false,val issue:String?=null,val rail:String="reviewed",val entries:List<PrivacyFiling> = emptyList(),val after:String?=null,val historyRead:Boolean=false,val currentTicket:RightsTicket?=null)
internal class PrivacyIntakeViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(IntakeUi());val state=m.asStateFlow();private var gen=0;private var t:String?=null;private var b="";private var slot:String?=null;private var api:RightsReadApi?=null;private var job:Job?=null
 fun active()=t!=null&&SessionManager.token()==t&&b.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==b
 private val prefs get()=ZylodApp.instance.securePrefs
 private fun keep(f:FrozenRights?):Boolean{val k=slot?:return false;if(!active())return false;return runCatching{val e=prefs.edit();if(f==null)e.remove(k)else e.putString(k,ApiClient.json.encodeToString(FrozenRights.serializer(),f));e.commit()}.getOrDefault(false)}
 private suspend fun read(a:RightsReadApi,owner:String)=a.dashboard().let{r->r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner)}?.data}
 fun load(){val n=++gen;job?.cancel();t=SessionManager.token();b="";api=null;slot=null;m.value=IntakeUi();val token=t?:run{m.value=IntakeUi(false,guest=true);return}
  job=viewModelScope.launch{try{val base=ServerConfig.resolve(ctx).trimEnd('/');if(n!=gen||SessionManager.token()!=token)return@launch;b=base;val wire=reviewedOwnerWire(base,token){active()&&t==token}
   val res=wire.create(CurrentProfileApi::class.java).profile();if(n!=gen||!active())return@launch;if(res.code()==401){m.value=IntakeUi(false,guest=true);return@launch}
   val owner=res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.valid()}?.data?.id?:error("owner");val a=wire.create(RightsReadApi::class.java);val v=read(a,owner)?:error("rights")
   if(n!=gen||!active())return@launch
   val k="rights_original_v1_"+MessageDigest.getInstance("SHA-256").digest((base.length.toString()+":"+base+owner).toByteArray()).joinToString(""){"%02x".format(it)}
   val f=prefs.getString(k,null)?.let{ApiClient.json.decodeFromString(FrozenRights.serializer(),it)};require(f==null||f.cmd.ownerId==owner&&f.cmd.expected.valid()&&f.cmd.requestType in rightsKinds&&f.cmd.acknowledgeRequestOnly)
   slot=k;api=a;m.value=IntakeUi(false,view=v,pending=f);if(f!=null)recover()
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==gen)m.value=IntakeUi(false,issue="read")}}}
 fun file(type:String,reviewed:RightsContext,ack:Boolean){val s=m.value;val v=s.view?:return;if(!active()||s.loading||s.pending!=null||type !in v.requestTypes||!ack||!v.reauthentication.recent||reviewed!=v.review)return
  write(FrozenRights(UUID.randomUUID().toString(),RightsCommand(v.ownerId,type,reviewed,true)))}
 fun retry(){val s=m.value;if(!s.loading&&s.missing&&s.original==null)s.pending?.let(::write)}
 private fun write(f:FrozenRights){val a=api?:return;val s=m.value;val n=gen;if(!active()||s.loading||s.view?.ownerId!=f.cmd.ownerId)return;if(!keep(f)){m.value=s.copy(issue="storage");return}
  m.value=s.copy(loading=true,pending=f,issue=null,missing=false);job=viewModelScope.launch{try{val r=a.file(f.key,f.cmd);if(n!=gen||!active())return@launch
   val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f.cmd.ownerId,f.cmd)}?.data;if(got!=null){m.value=m.value.copy(loading=false,original=got,issue=null);return@launch}
   val code=runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
   if(r.code()==403&&code=="RECENT_SIGN_IN_REQUIRED"||r.code()==409&&code=="REVIEWED_PRIVACY_CONTEXT_CHANGED"){
    val fresh=read(a,f.cmd.ownerId);if(n!=gen||!active())return@launch;if(fresh!=null&&keep(null)){m.value=IntakeUi(false,view=fresh,issue=if(r.code()==403)"reauth"else "changed");return@launch}}
   lookup(a,f,n)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==gen&&active())lookup(a,f,n)}}}
 fun recover(){val s=m.value;val f=s.pending?:return;val a=api?:return;if(!active()||s.loading)return;val n=gen;m.value=s.copy(loading=true,issue=null);job=viewModelScope.launch{lookup(a,f,n)}}
 private suspend fun lookup(a:RightsReadApi,f:FrozenRights,n:Int){try{val r=a.original(f.key);if(n!=gen||!active())return;val got=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(f.cmd.ownerId,f.cmd)}?.data
  val code=if(got==null)runCatching{ApiClient.json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()else null
  m.value=m.value.copy(loading=false,original=got,issue=if(got==null)"uncertain"else null,missing=r.code()==404&&code=="PRIVACY_FILING_NOT_FOUND")
 }catch(e:CancellationException){throw e}catch(_:Exception){if(n==gen&&active())m.value=m.value.copy(loading=false,issue="uncertain",missing=false)}}
 fun done(){val s=m.value;if(active()&&!s.loading&&s.original!=null&&keep(null))load()}
 fun checkStatus(row:PrivacyFiling){
  val s=m.value;val v=s.view?:return;val a=api?:return;val id=row.ticketId?:return;val n=gen
  if(!active()||s.loading||!row.valid(v.ownerId)||row!=s.original&&row !in s.entries)return
  m.value=s.copy(loading=true,issue=null,currentTicket=null)
  job=viewModelScope.launch{try{val resp=a.currentTicket(id);if(n!=gen||!active())return@launch
   val ticket=resp.body()?.takeIf{resp.isSuccessful&&it.success&&it.data.id==id&&it.data.userId==v.ownerId&&it.data.status.isNotBlank()}?.data
   m.value=m.value.copy(loading=false,currentTicket=ticket,issue=if(ticket==null)"ticket"else null)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==gen&&active())m.value=m.value.copy(loading=false,issue="ticket")}}
 }
 fun history(rail:String,more:Boolean=false){val s=m.value;val v=s.view?:return;val a=api?:return;val n=gen;if(!active()||s.loading||rail !in setOf("reviewed","legacy")||s.pending!=null)return
  if(more&&(rail!=s.rail||s.after==null))return;val cursor=if(more)s.after else null
  m.value=s.copy(loading=true,issue=null,rail=rail,entries=if(more)s.entries else emptyList(),after=cursor,historyRead=more)
  job=viewModelScope.launch{try{val r=a.page(rail=rail,after=cursor);if(n!=gen||!active())return@launch;val pg=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(v.ownerId,rail)}?.data?:error("history")
   if(cursor!=null&&cursor==pg.nextCursor)error("cursor");val all=(if(more)s.entries else emptyList())+pg.items
   m.value=m.value.copy(loading=false,historyRead=true,entries=all.distinctBy{it.id},after=pg.nextCursor)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==gen&&active())m.value=m.value.copy(loading=false,issue="history")}}}
}
