package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal class CreditAvailabilityViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(CreditAvailability.Loading);val state=m.asStateFlow()
 private var g=0;private var job:Job?=null;private var token:String?=null;private var host=""
 fun live()=token!=null && token==SessionManager.token() && host.isNotBlank() && host==ServerConfig.cached(ctx)?.trimEnd('/')
 fun leave(){g++;job?.cancel();token=null;host="";m.value=CreditAvailability.Loading}
 fun read(score:Boolean){
    leave();val current=g;val t=SessionManager.token()?:run{m.value=CreditAvailability.Login;return};token=t
    job=viewModelScope.launch{try{
       val base=ServerConfig.resolve(ctx).trimEnd('/');if(current!=g||t!=SessionManager.token())return@launch;host=base
       val a=reviewedOwnerWire(base,t){g==current && live()}.create(CreditStatusApi::class.java)
       val result=withContext(Dispatchers.IO){readCreditAvailability(if(score)a.score()else a.facility(),ApiClient.json)}
       if(current==g&&live())m.value=result
    }catch(e:CancellationException){throw e}catch(_:Exception){if(current==g&&t==SessionManager.token())m.value=CreditAvailability.ReadError}}
 }
}
