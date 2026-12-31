package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ProfileApi
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal enum class BankIssue{Login,Permission,Read,Limit,Changed,Unconfirmed}
internal data class BankRegister(val rows:List<BankRefRow> = emptyList(),val busy:Boolean=true,
 val issue:BankIssue?=null,val confirmed:BankAction?=null)
private class BankRead(val issue:BankIssue):Exception()
internal class BankAccountsViewModel(private val ctx:Context):ViewModel(){
 private val _s=MutableStateFlow(BankRegister());val state=_s.asStateFlow()
 private var generation=0;private var task:Job?=null;private var base="";private var token:String?=null;private var port:BankRefApi?=null
 fun active()=token!=null&&token==SessionManager.token()&&ServerConfig.cached(ctx)?.trimEnd('/')==base
 private fun current(g:Int)=g==generation&&active()
 private fun stop(i:BankIssue){_s.value=BankRegister(busy=false,issue=i)}
 private suspend fun read(api:BankRefApi):List<BankRefRow>{
    val r=api.book()
    if(!r.isSuccessful)throw BankRead(when(r.code()){401->BankIssue.Login;403->BankIssue.Permission;429->BankIssue.Limit;else->BankIssue.Read})
    return checkedBankRows(r.body()?.takeIf{it.success}?.data)?:throw BankRead(BankIssue.Read)
 }
 fun load(){
    val g=++generation;task?.cancel();port=null;token=SessionManager.token();base="";_s.value=BankRegister()
    val t=token?:run{stop(BankIssue.Login);return}
    task=viewModelScope.launch{try{
        val b=ServerConfig.resolve(ctx).trimEnd('/');if(generation!=g||SessionManager.token()!=t)return@launch;base=b
        val wire=pinnedPaymentWire(b,t);val r=wire.create(ProfileApi::class.java).me()
        if(!current(g))return@launch
        if(r.code()==401){stop(BankIssue.Login);return@launch}
        val me=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?:throw BankRead(BankIssue.Read)
        if(me.id.isBlank()){stop(BankIssue.Permission);return@launch}
        val api=wire.create(BankRefApi::class.java);val rows=read(api)
        if(current(g)){port=api;_s.value=BankRegister(rows,false)}
    }catch(e:CancellationException){throw e}catch(e:Exception){if(generation==g)stop((e as? BankRead)?.issue?:BankIssue.Read)}}
 }
 fun change(row:BankRefRow,action:BankAction){
    val g=generation;val api=port?:return;val s=_s.value
    if(s.busy||s.issue!=null||!current(g)||row !in s.rows)return
    _s.value=s.copy(busy=true,confirmed=null)
    task=viewModelScope.launch{
        var rows=s.rows
        val outcome=changeBankReference(row,action,{current(g)},{read(api).also{rows=it}}){
            if(action==BankAction.Remove)api.remove(row.id)else api.prefer(row.id,BankPreferred(true))
        }
        if(!current(g))return@launch
        _s.value=when(outcome){
          BankOutcome.Confirmed->BankRegister(rows,false,confirmed=action)
          BankOutcome.Changed->BankRegister(rows,false,BankIssue.Changed)
          BankOutcome.Unconfirmed->BankRegister(busy=false,issue=BankIssue.Unconfirmed)
          BankOutcome.ReadFailed->BankRegister(busy=false,issue=BankIssue.Read)
          BankOutcome.ScopeChanged->BankRegister(busy=false,issue=BankIssue.Login)
        }
    }
 }
}
