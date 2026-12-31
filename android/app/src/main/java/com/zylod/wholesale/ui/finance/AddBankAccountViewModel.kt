package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import java.util.UUID

internal enum class BankFormIssue {Login,Read,Invalid,Pending,NotFound,Conflict,Rejected,Disk}
internal data class BankDraftUi(val busy:Boolean=true,val form:BankReferenceInput=BankReferenceInput(),val review:Boolean=false,
 val errors:Set<BankField> = emptySet(),val issue:BankFormIssue?=null,val pending:Boolean=false,val receipt:SavedBankFiling?=null,val created:Boolean?=null)
/** Only the opaque filing key is persisted. A number, holder, branch, routing or
 * session token is never stored in the receipt journal, including after process death. */
internal class AddBankAccountViewModel(private val ctx:Context):ViewModel(){
 private val _s=MutableStateFlow(BankDraftUi());val state=_s.asStateFlow()
 private val prefs=ctx.getSharedPreferences("bank_reference_filing_key_v1",Context.MODE_PRIVATE)
 private var gen=0;private var task:Job?=null;private var base="";private var scope="";private var token:String?=null;private var key:String?=null;private var api:BankFilingApi?=null
 fun active()=token!=null&&token==SessionManager.token()&&ServerConfig.cached(ctx)?.trimEnd('/')==base
 private fun current(g:Int)=g==gen&&active()
 private fun fail(i:BankFormIssue){_s.value=BankDraftUi(busy=false,issue=i)}
 private fun readKey(scope:String):String?=prefs.getString(scope,null)?.also{require(UUID.fromString(it).toString()==it)}
 private suspend fun reserve(scope:String,k:String)=withContext(Dispatchers.IO){synchronized(lock){readKey(scope)==null&&prefs.edit().putString(scope,k).commit()}}
 private suspend fun clear(scope:String,k:String)=withContext(Dispatchers.IO){synchronized(lock){readKey(scope)==k&&prefs.edit().remove(scope).commit()}}
 private companion object{val lock=Any()}
 fun load(){
  val g=++gen;task?.cancel();scope="";base="";api=null;key=null;token=SessionManager.token();_s.value=BankDraftUi()
  val t=token?:run{fail(BankFormIssue.Login);return}
  task=viewModelScope.launch{try{
    val b=ServerConfig.resolve(ctx).trimEnd('/');if(g!=gen||SessionManager.token()!=t)return@launch;base=b
    val http=pinnedPaymentWire(b,t);val r=http.create(ProfileApi::class.java).me()
    if(!current(g))return@launch
    if(r.code()==401){fail(BankFormIssue.Login);return@launch};val p=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?:error("identity")
    require(p.id.isNotBlank());val scoped=checkoutAttemptScope(b,p.id)
    val k=try{withContext(Dispatchers.IO){synchronized(lock){readKey(scoped)}}}catch(_:Exception){if(current(g))fail(BankFormIssue.Disk);return@launch}
    if(!current(g))return@launch;scope=scoped;api=http.create(BankFilingApi::class.java);key=k
    _s.value=BankDraftUi(busy=false,pending=k!=null,issue=if(k==null)null else BankFormIssue.Pending)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen)fail(BankFormIssue.Read)}}
 }
 fun edit(f:BankField,v:String){val s=_s.value;if(active()&&!s.busy&&!s.pending&&!s.review&&s.receipt==null)_s.value=s.copy(form=s.form.edit(f,v),errors=s.errors-f,issue=null)}
 fun preferred(b:Boolean){val s=_s.value;if(active()&&!s.busy&&!s.pending&&!s.review&&s.receipt==null)_s.value=s.copy(form=s.form.copy(isDefault=b))}
 fun review(){val s=_s.value;if(!active()||s.busy||s.pending||s.receipt!=null)return
    val v=normalizedBankInput(s.form);_s.value=if(v==null)s.copy(errors=invalidBankInput(s.form),issue=BankFormIssue.Invalid)else s.copy(review=true,form=v,errors=emptySet(),issue=null)}
 fun backToForm(){val s=_s.value;if(active()&&!s.busy&&s.review)_s.value=s.copy(review=false)}
 fun save(){
    val s=_s.value;val wire=api?:return;val g=gen;val scoped=scope;val v=normalizedBankInput(s.form)?:return
    if(!current(g)||s.busy||s.pending||s.receipt!=null||!s.review)return
    _s.value=s.copy(busy=true)
    task=viewModelScope.launch{try{
       val k=UUID.randomUUID().toString()
       if(!reserve(scoped,k)){if(current(g))fail(BankFormIssue.Disk);return@launch}
       if(!current(g))return@launch;key=k;_s.value=BankDraftUi(busy=true,pending=true)
       handle(g,scoped,k,wire.file(k,v),v)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g))_s.value=BankDraftUi(busy=false,pending=key!=null,issue=if(key==null)BankFormIssue.Disk else BankFormIssue.Pending)}}
 }
 fun recover(){
    val s=_s.value;val wire=api?:return;val k=key?:return;val g=gen;val scoped=scope
    if(!current(g)||s.busy||!s.pending)return;_s.value=BankDraftUi(busy=true,pending=true)
    task=viewModelScope.launch{try{handle(g,scoped,k,wire.receipt(k),null)}catch(e:CancellationException){throw e}
        catch(_:Exception){if(current(g))_s.value=BankDraftUi(busy=false,pending=true,issue=BankFormIssue.Pending)}}
 }
 private suspend fun handle(g:Int,scoped:String,k:String,r:retrofit2.Response<BankFilingEnvelope>,v:BankReferenceInput?){
    if(!current(g))return
    val receipt=r.body()?.takeIf{r.isSuccessful&&(v!=null||r.code()==200)}?.checked(v)
    if(receipt!=null){val ok=clear(scoped,k);if(!current(g))return
       if(!ok){_s.value=BankDraftUi(busy=false,pending=true,issue=BankFormIssue.Disk);return}
       key=null;_s.value=BankDraftUi(busy=false,receipt=receipt,created=r.body()?.created);return}
    val error=r.errorBody()?.string()?.let{runCatching{ApiClient.json.parseToJsonElement(it) as? kotlinx.serialization.json.JsonObject}.getOrNull()}
    val code=(error?.get("code") as? kotlinx.serialization.json.JsonPrimitive)?.content
    // A structured input rejection on the FIRST write is not a missing receipt on recovery.
    if(v!=null&&r.code()==400&&error?.get("error")!=null&&clear(scoped,k)){
       if(current(g)){key=null;fail(BankFormIssue.Rejected)};return
    }
    if(current(g))_s.value=BankDraftUi(busy=false,pending=true,issue=when{
        r.code()==401->BankFormIssue.Login;r.code()==409->BankFormIssue.Conflict
        v==null&&r.code()==404&&code=="BANK_REFERENCE_FILING_NOT_FOUND"->BankFormIssue.NotFound
        else->BankFormIssue.Pending})
 }
}
