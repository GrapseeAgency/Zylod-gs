package com.zylod.wholesale.ui.delivery
import android.content.Context
import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class ShipmentRecord(val loading:Boolean=false,val failure:Int?=null,val order:ShipmentReadOrder?=null,val live:ShipmentLive?=null,val liveError:Int?=null,val readAt:Long=0)
internal class ShipmentReadViewModel(private val ctx:Context):ViewModel(){
 private val mutable=MutableStateFlow(ShipmentRecord());val state=mutable.asStateFlow()
 private var gen=0;private var job:Job?=null;private var token:String?=null;private var origin="";private var owner=""
 private fun active()=token!=null&&token==SessionManager.token()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 fun current(o:ShipmentReadOrder,r:ShipmentRoute?)=r!=null&&mutable.value.order===o&&active()&&o.belongs(r.order,owner)
 fun load(route:ShipmentRoute?,withPosition:Boolean){
  val g=++gen;job?.cancel();owner="";origin="";token=SessionManager.token();mutable.value=ShipmentRecord()
  if(route==null)return
  val t=token?:run{mutable.value=ShipmentRecord(failure=401);return};mutable.value=ShipmentRecord(loading=true)
  job=viewModelScope.launch{try{
    val b=ServerConfig.resolve(ctx).trimEnd('/');if(gen!=g||SessionManager.token()!=t)return@launch;origin=b
    val h=pinnedPaymentWire(b,t);val pr=h.create(ProfileApi::class.java).me();if(gen!=g||!active())return@launch
    val p=pr.body()?.takeIf{pr.isSuccessful&&it.success}?.data
    if(p==null||p.id.isBlank()){mutable.value=ShipmentRecord(failure=if(pr.isSuccessful)502 else pr.code());return@launch}
    owner=p.id;val a=h.create(ShipmentReadApi::class.java);val rr=a.order(route.order);if(gen!=g||!active())return@launch
    val o=rr.body()?.takeIf{rr.isSuccessful&&it.success}?.data
    if(o==null||!o.belongs(route.order,p.id)){mutable.value=ShipmentRecord(failure=if(!rr.isSuccessful)rr.code() else if(o?.buyerId!=p.id)403 else 502);return@launch}
    if(route.shipment!=null&&o.subOrders.none{it.id==route.shipment}){mutable.value=ShipmentRecord(failure=404);return@launch}
    if(!withPosition){mutable.value=ShipmentRecord(order=o);return@launch}
    val live=try{a.live(route.order)}catch(e:CancellationException){throw e}catch(_:Exception){null}
    if(gen==g&&active())mutable.value=ShipmentRecord(order=o,live=live?.takeIf{it.isSuccessful}?.body(),liveError=if(live?.isSuccessful==true)null else live?.code()?:503,readAt=SystemClock.elapsedRealtime())
  }catch(e:CancellationException){throw e}catch(_:Exception){if(gen==g)mutable.value=ShipmentRecord(failure=503)}}
 }
}
