package com.zylod.wholesale.ui.wallet

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class WalletReviewUi(val busy:Boolean=false,val data:OwnerWallet?=null,val issue:String?=null,val readAt:Long?=null)
internal class OwnerWalletViewModel(private val ctx:Context,private val breakdown:Boolean):ViewModel(){
 private val m=MutableStateFlow(WalletReviewUi(true));val state=m.asStateFlow()
 private var token:String?=null;private var origin="";private var gen=0;private var job:Job?=null
 fun active()=token!=null&&SessionManager.token()==token&&origin.isNotBlank()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 fun leave(){++gen;job?.cancel();token=null;origin="";m.value=WalletReviewUi()}
 fun load(){
  val same=active();val previous=m.value.takeIf{same};val n=++gen;job?.cancel();token=SessionManager.token();if(!same)origin=""
  // Old builds saved an unbound, unencrypted snapshot across accounts. Discard it without ever reading its contents.
  ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE).edit().remove("native_wallet_cache").remove("native_balance_overview_cache").apply()
  val t=token?:run{m.value=WalletReviewUi(issue="login");return};m.value=WalletReviewUi(busy=true,data=previous?.data,readAt=previous?.readAt)
  job=viewModelScope.launch{try{
   val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=gen||SessionManager.token()!=t)return@launch
   if(origin!=b){m.value=WalletReviewUi(true);origin=b};val wire=reviewedOwnerWire(b,t){active()&&token==t}
   val p=wire.create(CurrentProfileApi::class.java).profile();if(n!=gen||!active())return@launch
   if(!p.isSuccessful){failed(p.code());return@launch};val owner=p.body()?.takeIf{it.success&&it.data.valid()}?.data?:error("owner")
   if(owner.userType !in setOf("buyer","supplier")){failed(403);return@launch}
   if(m.value.data?.let{it.ownerId!=owner.id||it.role!=owner.userType}==true)m.value=WalletReviewUi(true)
   val a=wire.create(OwnerWalletApi::class.java);val r=if(breakdown)a.breakdown()else a.wallet();if(n!=gen||!active())return@launch
   if(!r.isSuccessful){failed(r.code());return@launch};val v=r.body()?.takeIf{it.success&&it.data.validFor(owner.id,owner.userType)}?.data
   m.value=if(v!=null)WalletReviewUi(data=v,readAt=System.currentTimeMillis())else WalletReviewUi(issue="inconsistent")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==gen&&SessionManager.token()==t){if(active())failed(503)else m.value=WalletReviewUi(issue="unavailable")}}}
 }
 private fun failed(code:Int){val issue=when(code){401->"login";403->"role";404->"missing";429->"limited";else->"unavailable"}
  m.value=if(code==429||code>=500)m.value.copy(busy=false,issue=issue)else WalletReviewUi(issue=issue)}
}
