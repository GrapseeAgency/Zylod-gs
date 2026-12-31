package com.zylod.wholesale.ui.profile

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class ProfileUiState(val busy:Boolean=false,val guest:Boolean=false,val error:Int?=null,val profile:OwnerProfile?=null,
 val session:OwnerSession?=null,val sessionError:Boolean=false,val logoutError:Boolean=false,val logoutReceipt:Boolean=false)
internal class ProfileViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ProfileUiState(busy=true));val state=m.asStateFlow()
 private var seq=0;private var job:Job?=null;private var token:String?=null;private var origin="";private var api:CurrentProfileApi?=null
 fun active()=token!=null&&token==SessionManager.token()&&origin.isNotBlank()&&origin==ServerConfig.cached(ctx)?.trimEnd('/')
 fun load(needSession:Boolean=false){
    val n=++seq;job?.cancel();token=SessionManager.token();origin="";api=null
    val t=token?:run{m.value=ProfileUiState(guest=true);return};m.value=ProfileUiState(busy=true)
    job=viewModelScope.launch{try{
       val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=seq||SessionManager.token()!=t)return@launch;origin=b
       val wire=pinnedPaymentWire(b,t).create(CurrentProfileApi::class.java);api=wire
       val res=wire.profile();if(n!=seq||!active())return@launch
       val p=res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.valid()}?.data
       if(p==null){m.value=ProfileUiState(error=if(res.isSuccessful)502 else res.code());return@launch}
       if(!needSession){m.value=ProfileUiState(profile=p);return@launch}
       val read=try{wire.session()}catch(e:CancellationException){throw e}catch(_:Exception){null}
       if(n!=seq||!active())return@launch
       if(read?.code()==401){m.value=ProfileUiState(error=401);return@launch}
       val si=read?.body()?.takeIf{read.isSuccessful&&it.success}?.data
       m.value=ProfileUiState(profile=p,session=si,sessionError=si==null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq)m.value=ProfileUiState(error=503)}}
 }
 /** Confirm the reviewed session only. An unrelated later login is never cleared.
  * A lost logout reply is established, if possible, via the original session's own GET. */
 fun logout(reviewedId:String){
    val p=m.value.profile?:return;val a=api?:return;val t=token?:return;val n=seq
    if(!active()||m.value.busy||p.id!=reviewedId)return
    m.value=m.value.copy(busy=true,logoutError=false)
    job=viewModelScope.launch{try{
       val res=try{a.logout()}catch(e:CancellationException){throw e}catch(_:Exception){null}
       if(n!=seq||!active())return@launch
       val ok=res?.body()?.takeIf{res.isSuccessful}?.success==true||res?.code()==401
       val closed=if(ok)true else try{a.session().code()==401}catch(e:CancellationException){throw e}catch(_:Exception){false}
       if(n!=seq||!active())return@launch
       if(closed){if(SessionManager.clearIfCurrent(t)){m.value=ProfileUiState(guest=true,logoutReceipt=true)}}else m.value=ProfileUiState(profile=p,logoutError=true)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq&&active())m.value=ProfileUiState(profile=p,logoutError=true)}}
 }
 fun localLogout(reviewedId:String){val p=m.value.profile?:return;val t=token?:return
    if(active()&&p.id==reviewedId&&m.value.logoutError&&SessionManager.clearIfCurrent(t))m.value=ProfileUiState(guest=true)
 }
}
