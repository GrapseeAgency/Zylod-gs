package com.zylod.wholesale.ui.seller

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

internal data class ShipmentDeskState(val busy:Boolean=true,val issue:String?=null,val owner:String?=null,val shop:String?=null,val mode:String="cases",val ref:ShipmentRef?=null,val condition:String="",val source:List<ShipmentCase> = emptyList(),val after:String?=null,val from:Int=0,val total:Int?=null,val chosen:ShipmentCase?=null,val ticket:ShipmentTicket?=null,val notice:ShipmentNotice?=null,
 val requests:List<WholesaleRequest> = emptyList(),val request:WholesaleRequest?=null,val page:Int=1,val pages:Int=0)
internal class ShipmentDeskViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ShipmentDeskState());val state=m.asStateFlow();private var n=0;private var token:String?=null;private var base="";private var job:Job?=null;private var api:ShipmentDeskApi?=null
 private fun alive(i:Int)=i==n&&token!=null&&token==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 fun leave(){n++;job?.cancel();api=null;token=null;base="";m.value=ShipmentDeskState()}
 override fun onCleared(){leave();super.onCleared()}
 private fun why(code:Int)=when(code){401->"login";403->"denied";404->"missing";409->"changed";429->"limit";else->"unconfirmed"}
 fun enter(mode:String,r:ShipmentRef?,id:String?,validRoute:Boolean){leave();val i=n
    if(!validRoute||mode !in setOf("cases","requests")||r?.valid()==false||id?.let{!authorId(it)}==true){m.value=ShipmentDeskState(busy=false,issue="scope",mode=mode);return}
    val key=SessionManager.token()?:run{m.value=ShipmentDeskState(busy=false,issue="login",mode=mode);return};token=key
    job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=i||token!=SessionManager.token())return@launch;base=b;val w=isolatedEditWire(b,key){alive(i)}
       val profile=w.create(CurrentProfileApi::class.java).profile();if(!alive(i))return@launch;val o=profile.body()?.takeIf{profile.isSuccessful&&it.success&&it.data.valid()}?.data
       if(o==null||o.userType!="supplier"){m.value=ShipmentDeskState(busy=false,issue=if(o==null)why(profile.code())else "denied",mode=mode);return@launch}
       val gate=w.create(SellerShipmentsApi::class.java).page("all",null,r?.orderId,1);if(!alive(i))return@launch;val g=gate.body()?.takeIf{gate.isSuccessful&&it.success&&it.data.valid(o.id,null,"all","",r?.orderId)}?.data
       if(g==null){m.value=ShipmentDeskState(busy=false,issue=why(gate.code()),mode=mode);return@launch}
       val a=w.create(ShipmentDeskApi::class.java);api=a;m.value=ShipmentDeskState(owner=o.id,shop=g.supplierProfileId,ref=r,mode=mode)
       when{mode=="cases"&&r!=null->cases(i,a,false);mode=="cases"->m.value=m.value.copy(busy=false,issue="choose");id!=null->exactRequest(i,a,id);else->requests(i,a,1)}
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==i)m.value=m.value.copy(busy=false,issue="unconfirmed")}}}
 private fun call(f:suspend(Int,ShipmentDeskApi)->Unit){val a=api?:return;val i=n;if(!alive(i)||m.value.busy)return;m.value=m.value.copy(busy=true,issue=null);job=viewModelScope.launch{try{f(i,a)}catch(e:CancellationException){throw e}catch(_:Exception){if(alive(i))m.value=m.value.copy(busy=false,issue="unconfirmed")}}}
 private suspend fun cases(i:Int,a:ShipmentDeskApi,more:Boolean){val s=m.value;val t=s.ref?:return;val next=if(more)s.after else null;val r=a.cases(t.orderId,t.shipmentId,20,next);if(!alive(i))return
    val d=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(s.owner!!,s.shop!!,t)}?.data
    if(d==null||more&&(d.next!=null&&d.next==next||d.rows.any{x->s.source.any{it.id==x.id&&it.kind==x.kind}})){m.value=s.copy(busy=false,issue=why(r.code()));return}
    m.value=s.copy(busy=false,source=if(more)s.source+d.rows else d.rows,from=if(more)s.source.size else 0,total=d.totalMatching,after=d.next,issue=null)}
 fun casePage(next:Boolean){val s=m.value;if(s.busy||s.chosen!=null)return;if(!next)m.value=s.copy(from=(s.from-20).coerceAtLeast(0))else if(s.from+20<s.source.size)m.value=s.copy(from=s.from+20)else if(s.after!=null)call{i,a->cases(i,a,true)}}
 fun choose(c:ShipmentCase){val s=m.value;if(!alive(n)||s.busy||c !in s.source||!c.valid())return;m.value=s.copy(chosen=c,ticket=null,notice=null,issue=null);if(c.openAs=="seller_ticket")openChosen()}
 fun openChosen(){val s=m.value;val c=s.chosen?:return;val t=s.ref?:return;call{i,a->if(c.openAs=="own_notification"){val r=a.openNotice(c.id);if(alive(i)){val d=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(t,c)}?.data;m.value=s.copy(notice=d,busy=false,issue=if(d==null)why(r.code())else null)}}
    else{val r=a.ticket(c.id);if(alive(i)){val d=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(s.shop!!,t,c)}?.data;m.value=s.copy(ticket=d,busy=false,issue=if(d==null)why(r.code())else null)}}}}
 private suspend fun requests(i:Int,a:ShipmentDeskApi,p:Int){val s=m.value;val r=a.requests(p,20,s.condition.ifEmpty{null});if(!alive(i))return;val d=r.body()?.takeIf{r.isSuccessful&&it.valid(s.shop!!,p)}
    m.value=if(d==null)s.copy(busy=false,issue=why(r.code()))else s.copy(busy=false,requests=d.data,request=null,total=d.pagination.total,page=p,pages=d.pagination.totalPages,issue=null)}
 fun search(q:String){val s=m.value;if(!alive(n)||s.busy||q.trim().length>120)return;m.value=s.copy(condition=q.trim());call{i,a->requests(i,a,1)}}
 fun requestPage(p:Int){if(p in 1..m.value.pages&&m.value.request==null)call{i,a->requests(i,a,p)}}
 private suspend fun exactRequest(i:Int,a:ShipmentDeskApi,id:String){val s=m.value;val r=a.request(id);if(!alive(i))return;val d=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(s.shop!!,id)}?.data;m.value=s.copy(busy=false,request=d,issue=if(d==null)why(r.code())else null)}
 fun request(id:String){if(authorId(id))call{i,a->exactRequest(i,a,id)}}
 fun backWithin():Boolean{val s=m.value;if(s.busy)return false
    if(s.chosen!=null){m.value=s.copy(chosen=null,ticket=null,notice=null,issue=null);return true}
    if(s.request!=null&&s.total!=null){m.value=s.copy(request=null,issue=null);return true};return false}
}
