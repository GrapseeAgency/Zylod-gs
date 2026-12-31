package com.zylod.wholesale.ui.checkout

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire

internal data class ConfirmationState(val loading:Boolean=false,val problem:Int?=null,val order:ConfirmationOrder?=null)
internal class CheckoutSuccessViewModel(private val ctx:Context):ViewModel(){
 private val mutable=MutableStateFlow(ConfirmationState());val state=mutable.asStateFlow()
 private var generation=0;private var job:Job?=null;private var token:String?=null;private var origin="";private var owner=""
 fun active()=token!=null&&SessionManager.token()==token&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 fun current(d:ConfirmationOrder,id:String?)=id!=null&&mutable.value.order===d&&active()&&d.belongs(id,owner)
 fun load(id:String?){
    val g=++generation;job?.cancel();owner="";origin="";token=SessionManager.token();mutable.value=ConfirmationState()
    if(id==null)return
    val t=token?:run{mutable.value=ConfirmationState(problem=401);return}
    mutable.value=ConfirmationState(loading=true)
    job=viewModelScope.launch{try{
        val base=ServerConfig.resolve(ctx).trimEnd('/');if(g!=generation||t!=SessionManager.token())return@launch;origin=base
        val http=pinnedPaymentWire(base,t);val me=http.create(ProfileApi::class.java).me();if(g!=generation||!active())return@launch
        val user=me.body()?.takeIf{me.isSuccessful&&it.success}?.data
        if(user==null||user.id.isBlank()){mutable.value=ConfirmationState(problem=if(me.isSuccessful)502 else me.code());return@launch}
        owner=user.id;val res=http.create(ConfirmationApi::class.java).read(id)
        if(g!=generation||!active())return@launch
        val d=res.body()?.takeIf{it.success&&res.isSuccessful}?.data
        mutable.value=if(d!=null&&d.belongs(id,user.id))ConfirmationState(order=d)
                      else ConfirmationState(problem=if(!res.isSuccessful)res.code() else if(d!=null&&d.buyerId!=user.id)403 else 502)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(g==generation)mutable.value=ConfirmationState(problem=503)}}
 }
}
