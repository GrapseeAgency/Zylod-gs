package com.zylod.wholesale.ui.seller

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.profile.CurrentProfileApi
import com.zylod.wholesale.ui.account.contactDigest
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class ShippingState(val busy:Boolean=true,val issue:String?=null,val owner:String?=null,val shop:String?=null,val section:String="register",val status:String="all",val q:String="",val orderFilter:String?=null,val rows:List<ShopShipment> = emptyList(),val total:Int?=null,val after:String?=null,val start:Int=0,
 val detail:ExactShipment?=null,val milestone:MilestoneReview?=null,val cancellation:CancelReview?=null,val key:ShipmentOriginalKey?=null,val filed:MilestoneOriginal?=null,val cancelled:CancelOriginal?=null,val absent:Boolean=false)
internal class SellerShipmentViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ShippingState());val state=m.asStateFlow();private var g=0;private var token:String?=null;private var base="";private var job:Job?=null;private var a:SellerShipmentsApi?=null;private var pref=""
 private val prefs get()=ZylodApp.instance.securePrefs
 fun live()=token!=null&&token==SessionManager.token()&&base.isNotBlank()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private fun active(i:Int)=i==g&&live()
 fun leave(){g++;job?.cancel();token=null;base="";pref="";a=null;m.value=ShippingState()}
 override fun onCleared(){leave();super.onCleared()}
 private fun issue(c:Int)=when(c){400,422->"terms";401->"login";403->"denied";404->"missing";409->"changed";428->"review";429->"limit";else->"unconfirmed"}
 private fun stored()=prefs.getString(pref,null)?.let{ApiClient.json.decodeFromString(ShipmentOriginalKey.serializer(),it)}
 fun enter(ref:ShipmentRef?,section:String,status:String="all",query:String="",orderFilter:String?=null){leave();val i=g
    if(ref?.valid()==false||section !in listOf("register","detail","milestone","cancel")||status !in shipmentStates||query.trim().length>120||orderFilter?.let{!authorId(it)}==true){m.value=ShippingState(busy=false,issue="scope");return}
    val key=SessionManager.token()?:run{m.value=ShippingState(busy=false,issue="login");return};token=key
    job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(i!=g||key!=SessionManager.token())return@launch;base=b;val w=isolatedEditWire(b,key){active(i)}
       val r=w.create(CurrentProfileApi::class.java).profile();if(!active(i))return@launch;val o=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data
       if(o==null||o.userType!="supplier"){m.value=ShippingState(busy=false,issue=if(o==null)issue(r.code())else "denied");return@launch}
       pref="zylod_seller_shipment_"+contactDigest(b,o.id);val api=w.create(SellerShipmentsApi::class.java);a=api;m.value=ShippingState(owner=o.id,orderFilter=orderFilter,status=status,q=query.trim())
       val k=stored();if(k!=null){require(k.valid()&&k.owner==o.id);original(i,api,k)}else if(ref==null)page(i,api,false)else detail(i,api,ref,section.takeUnless{it=="register"}?:"detail")
    }catch(e:CancellationException){throw e}catch(_:Exception){if(i==g)m.value=m.value.copy(busy=false,issue="unconfirmed")}}}
 private fun work(fn:suspend(Int,SellerShipmentsApi)->Unit){val api=a?:return;if(!live()||m.value.busy)return;val i=g;m.value=m.value.copy(busy=true,issue=null);job=viewModelScope.launch{try{fn(i,api)}catch(e:CancellationException){throw e}catch(_:Exception){if(active(i))m.value=m.value.copy(busy=false,issue="unconfirmed")}}}
 private suspend fun page(i:Int,a:SellerShipmentsApi,more:Boolean){val s=m.value;val owner=s.owner?:return;val after=if(more)s.after else null;val r=a.page(s.status,s.q.ifEmpty{null},s.orderFilter,20,after);if(!active(i))return
    val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(owner,s.shop,s.status,s.q,s.orderFilter)}?.data
    if(p==null||more&&(after==p.next&&after!=null||p.rows.any{x->s.rows.any{it.ref()==x.ref()}})){m.value=s.copy(busy=false,issue=issue(r.code()));return}
    m.value=s.copy(busy=false,issue=null,shop=p.supplierProfileId,section="register",rows=if(more)s.rows+p.rows else p.rows,start=if(more)s.rows.size else 0,total=p.totalMatching,after=p.next,detail=null,milestone=null,cancellation=null)}
 fun filter(status:String,query:String){val s=m.value;if(!live()||s.busy||s.key!=null||status !in shipmentStates||query.trim().length>120)return;m.value=s.copy(status=status,q=query.trim(),rows=emptyList(),total=null,after=null,start=0);work{i,a->page(i,a,false)}}
 fun turn(forward:Boolean){val s=m.value;if(s.busy||s.key!=null)return;if(!forward)m.value=s.copy(start=(s.start-20).coerceAtLeast(0));else if(s.start+20<s.rows.size)m.value=s.copy(start=s.start+20)else if(s.after!=null)work{i,a->page(i,a,true)}}
 private suspend fun detail(i:Int,a:SellerShipmentsApi,t:ShipmentRef,stage:String){val s=m.value;val o=s.owner?:return;val r=a.selected(t.shipmentId,t.orderId);if(!active(i))return
    val d=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(o,s.shop,t)}?.data
    m.value=if(d==null)s.copy(busy=false,issue=issue(r.code()),detail=null,milestone=null,cancellation=null)else s.copy(busy=false,shop=d.supplierProfileId,detail=d,section=stage,milestone=null,cancellation=null,issue=null)}
 fun select(t:ShipmentRef,stage:String="detail"){if(m.value.key==null&&t.valid()&&stage in setOf("detail","milestone","cancel"))work{i,a->detail(i,a,t,stage)}}
 fun backWithin():Boolean{val s=m.value;if(s.key!=null||s.busy)return false
   when(s.section){"review"->m.value=s.copy(section=if(s.cancellation!=null)"cancel"else "milestone",milestone=null,cancellation=null,issue=null);"milestone","cancel"->m.value=s.copy(section="detail",issue=null);"detail"->{if(s.total==null)return false;m.value=s.copy(section="register",detail=null,issue=null)};else->return false};return true}
 fun review(note:String,tracking:String){val s=m.value;val d=s.detail?:return;if(s.key!=null)return
    if(s.section=="milestone"){val b=MilestoneIntent(d.row.orderId,d.row.shipmentId,d.row.nextMilestone?:return,note.trim().ifEmpty{null},tracking.trim().ifEmpty{null});if(!b.valid(d.row)){m.value=s.copy(issue="terms");return}
       work{i,a->val r=a.preview(b);if(active(i)){val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(d,b)}?.data;m.value=if(p==null)s.copy(busy=false,issue=issue(r.code()))else s.copy(busy=false,section="review",milestone=p,cancellation=null,issue=null)}}}
    else if(s.section=="cancel"){val reason=note.trim();if(reason.length !in 3..500){m.value=s.copy(issue="terms");return};val b=CancelIntent(d.row.orderId,d.row.shipmentId,reason)
       work{i,a->val r=a.cancelPreview(b);if(active(i)){val p=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid(d,b)}?.data;m.value=if(p==null)s.copy(busy=false,issue=issue(r.code()))else s.copy(busy=false,section="review",milestone=null,cancellation=p,issue=null)}}}}
 private suspend fun original(i:Int,a:SellerShipmentsApi,k:ShipmentOriginalKey){if(!active(i))return;m.value=m.value.copy(section="receipt",shop=k.shop,key=k,detail=null,milestone=null,cancellation=null,filed=null,cancelled=null,absent=false)
    val (code,result)=if(k.kind=="cancel"){val r=a.cancelOriginal(k.key);r.code() to r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.matches(k)}?.data}else{val r=a.milestoneOriginal(k.key);r.code() to r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.matches(k)}?.data}
    if(active(i))m.value=m.value.copy(busy=false,filed=result as? MilestoneOriginal,cancelled=result as? CancelOriginal,absent=code==404,issue=if(result!=null||code==404)null else "original")}
 fun confirm(){val s=m.value;if(s.section!="review"||s.key!=null)return;val c=s.cancellation;val p=s.milestone;val d=s.detail?:return
    if(c!=null&&!c.valid(d,CancelIntent(c.orderId,c.shipmentId,c.reason))||p!=null&&!p.valid(d,p.proposed)||((c==null)==(p==null)))return
    val k=if(c!=null)ShipmentOriginalKey.cancel(c)else ShipmentOriginalKey.milestone(p!!);if(!k.valid()||k.owner!=s.owner||k.shop!=s.shop)return
    work{i,a->if(stored()!=null||!prefs.edit().putString(pref,ApiClient.json.encodeToString(ShipmentOriginalKey.serializer(),k)).commit()){m.value=s.copy(busy=false,issue="storage");return@work}
       m.value=m.value.copy(key=k,section="receipt");val code=try{if(c!=null)a.cancel(k.key,cancellationBody(c)).code() else a.milestone(k.key,milestoneBody(p!!)).code()}catch(e:CancellationException){throw e}catch(_:Exception){null}
       if(active(i)){original(i,a,k);if(active(i)&&m.value.absent&&code!=null&&code>=400)m.value=m.value.copy(issue=issue(code))}}}
 fun recover(){val k=m.value.key?:return;work{i,a->original(i,a,k)}}
 fun finish(){val s=m.value;val k=s.key?:return;if(!live()||s.busy||s.filed==null&&s.cancelled==null&&!s.absent)return;val ok=runCatching{stored()==k&&prefs.edit().remove(pref).commit()}.getOrDefault(false);if(ok)enter(k.ref,"detail")else m.value=s.copy(issue="storage")}
}
