package com.zylod.wholesale.ui.profile
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.reviewedOwnerWire
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class VerificationUi(val loading:Boolean=true,val guest:Boolean=false,val evidence:VerificationEvidence?=null,val error:Int?=null)
internal class AccountVerificationViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(VerificationUi());val state=m.asStateFlow();private var generation=0;private var task:Job?=null;private var t:String?=null;private var origin=""
 fun active()=t!=null&&SessionManager.token()==t&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 fun load(){val n=++generation;task?.cancel();t=SessionManager.token();origin="";val token=t?:run{m.value=VerificationUi(false,guest=true);return};m.value=VerificationUi()
  task=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=generation||t!=SessionManager.token())return@launch;origin=b
   val wire=reviewedOwnerWire(b,token){active()&&t==token}
   val p=wire.create(CurrentProfileApi::class.java).profile();if(n!=generation||!active())return@launch
   if(p.code()==401){m.value=VerificationUi(false,guest=true);return@launch};val me=p.body()?.takeIf{p.isSuccessful&&it.success&&it.data.valid()}?.data?:error("owner")
   val res=wire.create(VerificationReadApi::class.java).read();if(n!=generation||!active())return@launch
   val v=res.body()?.takeIf{res.isSuccessful&&it.success}?.data?.takeIf{it.valid(me)};m.value=VerificationUi(false,res.code()==401,v,if(v==null)res.code()else null)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation)m.value=VerificationUi(false,error=503)}}
 }
}
