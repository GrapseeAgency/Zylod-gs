package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class InsightsState(val busy:Boolean=true,val problem:String?=null,val owner:String?=null,val shop:String?=null,val chosen:EarningsWindow=EarningsWindow("7d"),val data:SupplierInsights?=null)
internal class SupplierSalesInsightsViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(InsightsState());val state=m.asStateFlow();private var n=0;private var token:String?=null;private var base="";private var job:Job?=null
 private fun active(i:Int)=i==n&&token!=null&&token==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 fun leave(){n++;job?.cancel();token=null;base="";m.value=InsightsState()}
 override fun onCleared(){leave();super.onCleared()}
 private fun why(c:Int)=when(c){400,422->"range";401->"login";403->"denied";429->"limit";else->"unconfirmed"}
 fun read(q:EarningsWindow,scopeValid:Boolean=true){val previous=m.value;val account=SessionManager.token();val previousShop=if(account!=null&&account==token&&base==ServerConfig.cached(ctx)?.trimEnd('/'))previous.shop else null;leave();val i=n
    if(!scopeValid||!verifiedAnalysisWindow(q)){m.value=InsightsState(busy=false,problem="range",chosen=q);return}
    token=account?:run{m.value=InsightsState(busy=false,problem="login",chosen=q);return};m.value=InsightsState(chosen=q)
    job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(i!=n||token!=SessionManager.token())return@launch;base=b;val w=isolatedEditWire(b,account){active(i)}
      val r=w.create(CurrentProfileApi::class.java).profile();if(!active(i))return@launch;val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data
      if(p==null||p.userType!="supplier"){m.value=m.value.copy(busy=false,problem=if(p==null)why(r.code())else "denied");return@launch}
      val s=w.create(SupplierInsightsApi::class.java).overview(q.mode,q.from,q.to);if(!active(i))return@launch;val d=s.body()?.takeIf{s.isSuccessful&&it.success&&it.data.valid(p.id,previousShop,q)}?.data
      m.value=InsightsState(false,if(d==null)why(s.code())else null,p.id,d?.supplierProfileId,q,d)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(i==n)m.value=m.value.copy(busy=false,problem="unconfirmed")}}}
}
