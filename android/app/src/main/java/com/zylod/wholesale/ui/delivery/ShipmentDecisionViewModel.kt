package com.zylod.wholesale.ui.delivery

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ProfileApi
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*
import retrofit2.Response

internal enum class DecisionKind{Feedback,Goods}
internal data class DecisionState(val busy:Boolean=true,val error:Int?=null,val pending:Boolean=false,val message:String?=null,
 val feedback:FeedbackPage?=null,val goods:GoodsPage?=null,val issued:GoodsReceipt?=null)
internal class ShipmentDecisionViewModel(private val ctx:Context):ViewModel(){
 private val mutable=MutableStateFlow(DecisionState());val state=mutable.asStateFlow()
 private val prefs=ctx.getSharedPreferences("native_private_shipment_filings_v1",Context.MODE_PRIVATE)
 private var gen=0;private var job:Job?=null;private var token:String?=null;private var origin="";private var who="";private var scope="";private var key:String?=null;private var port:DecisionApi?=null
 private var route:ShipmentRoute?=null;private var kind=DecisionKind.Feedback
 private companion object{val lock=Any()}
 fun active(r:ShipmentRoute)=r==route&&token!=null&&token==SessionManager.token()&&ServerConfig.cached(ctx)?.trimEnd('/')==origin
 private fun current(g:Int,r:ShipmentRoute)=g==gen&&active(r)
 private fun errorCode(r:Response<*>):String?=runCatching{Json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 private fun readKey(s:String):String?=prefs.getString(s,null)?.also{require(UUID.fromString(it).toString()==it)}
 private suspend fun persist(s:String,k:String)=withContext(Dispatchers.IO){synchronized(lock){readKey(s)==null&&prefs.edit().putString(s,k).commit()}}
 private suspend fun clear(s:String,k:String)=withContext(Dispatchers.IO){synchronized(lock){readKey(s)==k&&prefs.edit().remove(s).commit()}}
 fun load(r:ShipmentRoute,type:DecisionKind){
    val g=++gen;job?.cancel();token=SessionManager.token();origin="";who="";scope="";key=null;port=null;route=r;kind=type;mutable.value=DecisionState()
    if(r.shipment==null){mutable.value=DecisionState(busy=false,error=400);return}
    val t=token?:run{mutable.value=DecisionState(busy=false,error=401);return}
    job=viewModelScope.launch{try{
       val b=ServerConfig.resolve(ctx).trimEnd('/');if(g!=gen||t!=SessionManager.token())return@launch;origin=b
       val h=pinnedPaymentWire(b,t);val me=h.create(ProfileApi::class.java).me();if(!current(g,r))return@launch
       val u=me.body()?.takeIf{me.isSuccessful&&it.success}?.data
       if(u==null||u.userType!="buyer"||u.id.isBlank()){mutable.value=DecisionState(false,if(!me.isSuccessful)me.code()else 403);return@launch}
       val s=checkoutAttemptScope(b,u.id)+":"+type.name+":"+r.order+":"+r.shipment
       val k=try{withContext(Dispatchers.IO){synchronized(lock){readKey(s)}}}catch(_:Exception){if(current(g,r))mutable.value=DecisionState(false,503,message="journal");return@launch}
       if(!current(g,r))return@launch;who=u.id;scope=s;key=k;val a=h.create(DecisionApi::class.java);port=a
       if(k!=null){mutable.value=DecisionState(false,pending=true,message="pending");return@launch}
       if(type==DecisionKind.Feedback){
          val v=a.feedback(r.order,r.shipment);if(!current(g,r))return@launch;val f=v.body()?.takeIf{v.isSuccessful&&it.success}?.data?.takeIf{it.checked(r)}
          mutable.value=if(f!=null)DecisionState(false,feedback=f)else DecisionState(false,if(v.isSuccessful)502 else v.code())
       }else{
          val v=a.goods(r.order,r.shipment);if(!current(g,r))return@launch;val q=v.body()?.takeIf{v.isSuccessful&&it.success}?.data?.takeIf{it.checked(r)}
          mutable.value=if(q!=null)DecisionState(false,goods=q)else DecisionState(false,if(v.isSuccessful)502 else v.code())
       }
    }catch(e:CancellationException){throw e}catch(_:Exception){if(g==gen)mutable.value=DecisionState(false,503,pending=key!=null)}}
 }
 fun file(r:ShipmentRoute,stars:ServiceStars?=null,counts:GoodsDecision?=null){
   val st=mutable.value;val a=port?:return;val g=gen;val s=scope
   if(!current(g,r)||r.shipment==null||st.busy||st.pending||st.error!=null)return
   val f=st.feedback;val q=st.goods
   if(kind==DecisionKind.Feedback&&(f==null||!f.eligibility.canFile||!f.checked(r)||stars==null||!stars.valid()||stars.subOrderId!=r.shipment||counts!=null))return
   if(kind==DecisionKind.Goods&&(q==null||counts==null||q.decision(counts.lines.associate{it.orderItemId to it.receivedQuantity},counts.confirmedPhysicalCount)!=counts||stars!=null))return
   mutable.value=st.copy(busy=true)
   job=viewModelScope.launch{try{
     val k=UUID.randomUUID().toString();if(!persist(s,k)){if(current(g,r))mutable.value=DecisionState(false,503,message="journal");return@launch}
     if(!current(g,r))return@launch;key=k;mutable.value=DecisionState(true,pending=true)
     if(stars!=null){val v=a.fileFeedback(r.order,k,stars);val data=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
       if(data!=null&&data.checked(r)&&data.receipt?.matches(stars)==true)finish(g,r,s,k,DecisionState(false,feedback=data))
       else rejectOrKeep(g,r,s,k,v)}
     else{val v=a.fileGoods(r.order,k,counts!!);val data=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
       if(data!=null&&q!=null&&data.matches(q,counts))finish(g,r,s,k,DecisionState(false,goods=q,issued=data))
       else rejectOrKeep(g,r,s,k,v)}
   }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g,r))mutable.value=DecisionState(false,pending=key!=null,error=if(key==null)503 else null,message="pending")}}
 }
 private suspend fun finish(g:Int,r:ShipmentRoute,s:String,k:String,v:DecisionState){
   if(!current(g,r))return;val done=clear(s,k);if(!current(g,r))return
   if(done){key=null;mutable.value=v}else mutable.value=DecisionState(false,pending=true,message="journal")
 }
 private suspend fun rejectOrKeep(g:Int,r:ShipmentRoute,s:String,k:String,v:Response<*>){
    if(!current(g,r))return
    val code=errorCode(v)
    if(v.code() in setOf(409,422)&&code in setOf("GOODS_RECEIPT_REVIEW_CHANGED","INVALID_PHYSICAL_COUNT","SHIPMENT_FEEDBACK_ALREADY_FILED","SHIPMENT_NOT_DELIVERED","INVALID_SERVICE_FEEDBACK")){
       // A conclusive refusal to our first write, unlike a transport error, permits a fresh review.
       if(clear(s,k)&&current(g,r)){key=null;mutable.value=DecisionState(false,error=v.code(),message="review_changed");return}
    }
    if(current(g,r))mutable.value=DecisionState(false,pending=true,message=if(v.code()==409)"conflict" else "pending")
 }
 fun recover(r:ShipmentRoute){
   val a=port?:return;val k=key?:return;val s=scope;val g=gen
   if(!current(g,r)||r.shipment==null||mutable.value.busy||!mutable.value.pending)return
   mutable.value=DecisionState(true,pending=true)
   job=viewModelScope.launch{try{
      if(kind==DecisionKind.Feedback){val v=a.feedback(r.order,r.shipment,k);val f=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
         if(f!=null&&f.checked(r)&&f.receipt!=null)finish(g,r,s,k,DecisionState(false,feedback=f))else if(current(g,r))mutable.value=DecisionState(false,pending=true,message=if(v.code()==404&&errorCode(v)=="SERVICE_FEEDBACK_FILING_NOT_FOUND")"not_found" else "pending")
      }else{val v=a.original(r.order,r.shipment,k);val f=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
         if(f!=null&&f.checked(r))finish(g,r,s,k,DecisionState(false,issued=f))else if(current(g,r))mutable.value=DecisionState(false,pending=true,message=if(v.code()==404&&errorCode(v)=="GOODS_RECEIPT_NOT_FOUND")"not_found" else "pending")}
   }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g,r))mutable.value=DecisionState(false,pending=true,message="pending")}}
 }
 fun history(r:ShipmentRoute,n:Int){
   val a=port?:return;val st=mutable.value;val q=st.goods?:return;val g=gen
   if(!current(g,r)||st.busy||st.pending||r.shipment==null||n !in 1..(q.latestReceipt?.sequence?:0))return
   mutable.value=st.copy(busy=true);job=viewModelScope.launch{try{
      val v=a.original(r.order,r.shipment,null,n);if(!current(g,r))return@launch;val rec=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
      mutable.value=if(rec!=null&&rec.sequence==n&&rec.checked(r)&&rec.supplierId==q.supplierId)st.copy(issued=rec)else st.copy(error=if(v.isSuccessful)502 else v.code())
   }catch(e:CancellationException){throw e}catch(_:Exception){if(current(g,r))mutable.value=st.copy(error=503)}}
 }
}
