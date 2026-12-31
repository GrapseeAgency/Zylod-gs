package com.zylod.wholesale.ui.paychoice

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

internal fun pinnedPaymentWire(base:String,token:String):Retrofit=Retrofit.Builder().baseUrl(base.trimEnd('/')+"/")
 .client(OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
  .addInterceptor{c->check(SessionManager.token()==token);c.proceed(c.request().newBuilder().header("Authorization","Bearer "+token).build())}.build())
 .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
internal enum class MethodIssue{Login,Buyer,Read,Change,Limit,Page}
internal data class MethodUi(val busy:Boolean=true,val options:ChoiceData?=null,val choice:Choice?=null,val reviewed:PaymentBasis?=null,
 val saved:List<MaskedReference> = emptyList(),val next:String?=null,val refsRead:Boolean=false,val issue:MethodIssue?=null)
internal class OrdinaryPaymentViewModel(private val ctx:Context,private val refs:Boolean):ViewModel(){
 private val _s=MutableStateFlow(MethodUi());val state=_s.asStateFlow()
 private var seq=0;private var task:Job?=null;private var session:String?=null;private var who:String?=null;private var scope:String?=null;private var wire:OrdinaryChoicesApi?=null
 private fun current(g:Int)=seq==g&&session!=null&&SessionManager.token()==session
 private fun fail(p:MethodIssue){_s.value=MethodUi(busy=false,issue=p)}
 fun load(){
  val g=++seq;task?.cancel();val token=SessionManager.token();session=token;who=null;scope=null;wire=null;_s.value=MethodUi()
  if(token==null){fail(MethodIssue.Login);return}
  task=viewModelScope.launch{
   try{
    val base=ServerConfig.resolve(ctx);val http=pinnedPaymentWire(base,token);val r=http.create(ProfileApi::class.java).me()
    if(!current(g))return@launch
    if(r.code()==401){fail(MethodIssue.Login);return@launch};if(r.code()==429){fail(MethodIssue.Limit);return@launch}
    val me=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?:error("profile")
    if(!refs&&me.userType!="buyer"||me.id.isBlank()){fail(MethodIssue.Buyer);return@launch}
    val service=http.create(OrdinaryChoicesApi::class.java);val data=if(refs){
     val result=service.saved();if(result.code()==429){if(current(g))fail(MethodIssue.Limit);return@launch}
     val p=checkedRefs(me.id,null,result.body()?.takeIf{result.isSuccessful&&it.success}?.data)?:error("references")
     MethodUi(busy=false,saved=p.items,next=p.nextCursor,refsRead=true)
    }else{
     val result=service.methods();if(result.code()==429){if(current(g))fail(MethodIssue.Limit);return@launch}
     val v=checkedOptions(me.id,result.body()?.takeIf{result.isSuccessful&&it.success}?.data)?:error("methods")
     MethodUi(busy=false,options=v)
    }
    if(current(g)){who=me.id;scope=checkoutAttemptScope(base,me.id);wire=service;_s.value=data}
   }catch(e:CancellationException){throw e}catch(_:Exception){if(g==seq)fail(if(current(g))MethodIssue.Read else MethodIssue.Login)}
  }
 }
 fun isCurrentSession()=current(seq)
 fun next(){
  val s=_s.value;val cursor=s.next?:return;val service=wire?:return;val owner=who?:return;val g=seq;if(s.busy||!current(g)||!s.refsRead)return
  _s.value=s.copy(busy=true,issue=null)
  task=viewModelScope.launch{try{val r=service.saved(cursor=cursor);val p=checkedRefs(owner,cursor,r.body()?.takeIf{r.isSuccessful&&it.success}?.data)?:error("page")
   check(s.saved.none{a->p.items.any{it.id==a.id}});if(current(g))_s.value=s.copy(busy=false,saved=s.saved+p.items,next=p.nextCursor,issue=null)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))_s.value=s.copy(busy=false,issue=MethodIssue.Page)}}
 }
 fun choose(c:Choice,basis:PaymentBasis?){val s=_s.value;if(current(seq)&&!s.busy&&s.options!=null)_s.value=if(basis!=null&&basis.ownerScope!=scope)s.copy(choice=null,reviewed=null,issue=MethodIssue.Change)else s.copy(choice=c,reviewed=basis,issue=null)}
 fun confirm(basis:PaymentBasis?,accept:(Choice,Double?)->Unit){
  val s=_s.value;val g=seq;val c=s.choice?:return;val api=wire?:return;val owner=who?:return
  if(!current(g)||s.busy||!eligible(c,s.options,basis))return
  if(basis!=s.reviewed||basis?.ownerScope!=scope){_s.value=s.copy(choice=null,reviewed=null,issue=MethodIssue.Change);return}
  _s.value=s.copy(busy=true)
  task=viewModelScope.launch{try{
   val r=api.methods();val v=checkedOptions(owner,r.body()?.takeIf{r.isSuccessful&&it.success}?.data)?:error("recheck")
   if(!current(g))return@launch
   if(!eligible(c,v,basis)||c==Choice.Wallet&&s.options?.wallet!=v.wallet){
    _s.value=s.copy(busy=false,options=v,choice=null,reviewed=null,issue=MethodIssue.Change);return@launch}
   _s.value=s.copy(busy=false,options=v);accept(c,v.wallet?.available)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))_s.value=s.copy(busy=false,choice=null,reviewed=null,issue=MethodIssue.Read)}}
 }
}
