package com.zylod.wholesale.ui.delivery
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import java.util.UUID

@Serializable internal data class DispatchPending(val key:String,val terms:JsonObject)
internal data class ArrangementState(val busy:Boolean=true,val error:Int?=null,val attempts:AttemptsIndex?=null,val slots:SlotIndex?=null,val history:SlotHistory?=null,
 val pending:DispatchPending?=null,val receipt:MissedAttempt?=null,val window:SlotRecord?=null,val info:String?=null)
internal class ShipmentArrangementViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ArrangementState());val state=m.asStateFlow()
 private var generation=0;private var job:Job?=null;private var route:ShipmentRoute?=null;private var isSlots=false;private var token:String?=null;private var base="";private var scope="";private var role="";private var wire:ArrangementApi?=null
 private companion object{val lock=Any()};private val prefs get()=ZylodApp.instance.securePrefs
 fun active(r:ShipmentRoute)=route==r&&token!=null&&token==SessionManager.token()&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private suspend fun save(sc:String,old:DispatchPending?,next:DispatchPending?)=withContext(Dispatchers.IO){synchronized(lock){
  val a=prefs.getString(sc,null)?.let{Json.decodeFromString<DispatchPending>(it)}
  if(a!=old)false else if(next==null)prefs.edit().remove(sc).commit() else prefs.edit().putString(sc,Json.encodeToString(DispatchPending.serializer(),next)).commit()
 }}
 fun load(r:ShipmentRoute,slots:Boolean){
    val n=++generation;job?.cancel();route=r;isSlots=slots;base="";scope="";role="";wire=null;token=SessionManager.token();m.value=ArrangementState()
    val t=token?:run{m.value=ArrangementState(false,401);return};val ship=r.shipment?:run{m.value=ArrangementState(false,400);return}
    job=viewModelScope.launch{try{val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=generation||t!=SessionManager.token())return@launch;base=b
       val h=pinnedPaymentWire(b,t);val me=h.create(ProfileApi::class.java).me();if(!active(r)||n!=generation)return@launch
       val u=me.body()?.takeIf{me.isSuccessful&&it.success}?.data
       if(u==null||u.id.isBlank()||u.userType !in setOf("driver","buyer")){m.value=ArrangementState(false,if(!me.isSuccessful)me.code()else 403);return@launch}
       val sc="dispatch-v1:"+checkoutAttemptScope(b,u.id)+":"+r.order+":"+ship+":"+slots;val k=withContext(Dispatchers.IO){synchronized(lock){prefs.getString(sc,null)?.let{Json.decodeFromString<DispatchPending>(it)}}}
       if(!active(r)||n!=generation)return@launch;scope=sc;role=u.userType.orEmpty();val a=h.create(ArrangementApi::class.java);wire=a
       if(k!=null){require(UUID.fromString(k.key).toString()==k.key&&k.terms["subOrderId"]?.jsonPrimitive?.content==ship);m.value=ArrangementState(false,pending=k);return@launch}
       val v=read(r,a,ArrangementState(false),false,false);if(active(r)&&n==generation)m.value=v
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation)m.value=ArrangementState(false,503)}}
 }
 private fun act(r:ShipmentRoute,fn:suspend(ArrangementApi,ArrangementState)->ArrangementState){
   val n=generation;val st=m.value;val a=wire?:return;if(!active(r)||st.busy)return
   m.value=st.copy(busy=true,error=null);job=viewModelScope.launch{try{val o=fn(a,st);if(n==generation&&active(r))m.value=o}
      catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation&&active(r))m.value=m.value.copy(busy=false,error=503)}}
 }
 private suspend fun read(r:ShipmentRoute,a:ArrangementApi,st:ArrangementState,history:Boolean,more:Boolean):ArrangementState{
    val ship=r.shipment!!;val cursor=if(!more)null else (if(history)st.history?.nextCursor else if(isSlots)st.slots?.nextCursor else st.attempts?.nextCursor)?:return st
    if(history){val res=a.history(r.order,ship,cursor=cursor);val d=res.body()?.takeIf{res.isSuccessful&&it.success}?.data?.takeIf{it.checked(r)}
       if(d==null)return st.copy(error=if(res.isSuccessful)502 else res.code())
       if(more&&d.nextCursor!=null&&cursor==d.nextCursor)return st.copy(error=409)
       return ArrangementState(false,history=if(more)d.copy(items=(st.history!!.items+d.items).distinctBy{it.id})else d)}
    if(isSlots){val res=a.windows(r.order,ship,cursor);val d=res.body()?.takeIf{res.isSuccessful&&it.success}?.data?.takeIf{it.checked(r,role)}
       if(d==null)return st.copy(error=if(res.isSuccessful)502 else res.code())
       if(more&&(st.slots?.assignmentId!=d.assignmentId||st.slots?.currentBooking?.id!=d.currentBooking?.id||d.nextCursor!=null&&d.nextCursor==cursor))return st.copy(error=409)
       return ArrangementState(false,slots=if(more)d.copy(offers=(st.slots!!.offers+d.offers).distinctBy{it.id})else d)}
    val res=a.attempts(r.order,ship,cursor);val d=res.body()?.takeIf{res.isSuccessful&&it.success}?.data?.takeIf{it.checked(r,role)}
    if(d==null)return st.copy(error=if(res.isSuccessful)502 else res.code())
    if(more&&(st.attempts?.assignmentId!=d.assignmentId||d.nextCursor!=null&&cursor==d.nextCursor))return st.copy(error=409)
    return ArrangementState(false,attempts=if(more)d.copy(attempts=(st.attempts!!.attempts+d.attempts).distinctBy{it.id})else d)
 }
 fun browse(r:ShipmentRoute,history:Boolean=false,more:Boolean=false)=act(r){a,s->if(s.pending!=null)s else read(r,a,s,history,more)}
 private fun matches(r:ShipmentRoute,d:MissedAttempt,p:DispatchPending):Boolean{
   val c=Json.decodeFromJsonElement(ReportAttempt.serializer(),p.terms)
   return d.checked(r)&&d.assignmentId==c.expectedAssignmentId&&d.reason==c.reason&&d.subOrderId==c.subOrderId&&whenMs(d.attemptedAt)==whenMs(c.attemptedAt)
 }
 fun file(r:ShipmentRoute,cmd:JsonObject)=act(r){a,s->
   if(s.pending!=null||s.error!=null)return@act s
   if(isSlots){
     val page=s.slots?:return@act s;val op=cmd["action"]?.jsonPrimitive?.content
     if(!page.checked(r,role)||page.assignmentId!=cmd["expectedAssignmentId"]?.jsonPrimitive?.content||cmd["subOrderId"]?.jsonPrimitive?.content!=r.shipment)return@act s
     if(op=="book"){val offer=page.offers.singleOrNull{it.id==cmd["offerId"]?.jsonPrimitive?.content}?:return@act s
        if(page.book(r,offer,System.currentTimeMillis())!=cmd)return@act s.copy(error=409)}
     else if(op=="offer"){val from=whenMs(cmd["startsAt"]?.jsonPrimitive?.content);val end=whenMs(cmd["endsAt"]?.jsonPrimitive?.content)
        if(!page.capabilities.canOffer||from==null||end==null||end<=from||from<=System.currentTimeMillis())return@act s.copy(error=422)}else return@act s
   }else{val pg=s.attempts?:return@act s;val v=Json.decodeFromJsonElement(ReportAttempt.serializer(),cmd);val at=whenMs(v.attemptedAt)
      if(!pg.checked(r,role)||!pg.capabilities.canFile||v.reason !in pg.reasonCodes||v.subOrderId!=r.shipment||v.expectedAssignmentId!=pg.assignmentId||at==null||at>System.currentTimeMillis())return@act s.copy(error=422)}
   val k=DispatchPending(UUID.randomUUID().toString(),cmd);val sc=scope
   if(!save(sc,null,k))return@act ArrangementState(false,503,info="journal")
   if(!active(r)||scope!=sc)return@act ArrangementState(false,pending=k);m.value=ArrangementState(true,pending=k)
   try{
   val v:Response<*>;val confirmed:ArrangementState?
   if(isSlots){val x=a.fileSlot(r.order,k.key,cmd);val d=x.body()?.takeIf{x.isSuccessful&&it.success}?.data
      confirmed=d?.takeIf{it.originalOf(r,cmd)}?.let{ArrangementState(false,window=it)};v=x}
   else{val x=a.fileAttempt(r.order,k.key,Json.decodeFromJsonElement(ReportAttempt.serializer(),cmd));val d=x.body()?.takeIf{x.isSuccessful&&it.success}?.data
      confirmed=d?.takeIf{matches(r,it,k)}?.let{ArrangementState(false,receipt=it)};v=x}
   if(!active(r)||scope!=sc)return@act ArrangementState(false,pending=k)
   if(confirmed!=null&&save(sc,k,null))return@act confirmed
   val code=runCatching{Json.parseToJsonElement(v.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
   if(v.code() in setOf(404,409,422,403,503)&&code in setOf("DELIVERY_ASSIGNMENT_CHANGED","ATTEMPT_TIME_OUTSIDE_ASSIGNMENT","ATTEMPT_TIME_ALREADY_FILED","WINDOW_OFFER_CHANGED","CURRENT_BOOKING_CHANGED","WINDOW_NO_LONGER_AVAILABLE","ENTER_FUTURE_WINDOW","WINDOW_ALREADY_OFFERED","WINDOW_OFFER_NOT_FOUND","DRIVER_WINDOWS_NOT_CONFIGURED")&&save(sc,k,null))return@act ArrangementState(false,v.code(),info=if(isSlots&&code in setOf("WINDOW_OFFER_CHANGED","WINDOW_NO_LONGER_AVAILABLE","WINDOW_OFFER_NOT_FOUND"))"slot_gone" else "changed")
   original(r,a,ArrangementState(false,pending=k))
   }catch(e:CancellationException){throw e}catch(_:java.io.IOException){
      // POST may already have committed. Never send it again on a reconnect.
      if(active(r)&&scope==sc)original(r,a,ArrangementState(false,pending=k))else ArrangementState(false,pending=k)
   }
 }
 fun recover(r:ShipmentRoute)=act(r){a,s->original(r,a,s)}
 private suspend fun original(r:ShipmentRoute,a:ArrangementApi,s:ArrangementState):ArrangementState{
   val k=s.pending?:return s;val sc=scope;val confirmed:ArrangementState?;val code:Int
   if(isSlots){val v=a.priorSlot(r.order,r.shipment!!,k.key);confirmed=v.body()?.takeIf{v.isSuccessful&&it.success}?.data?.takeIf{it.originalOf(r,k.terms)}?.let{ArrangementState(false,window=it)};code=v.code()}
   else{val v=a.priorAttempt(r.order,r.shipment!!,k.key);confirmed=v.body()?.takeIf{v.isSuccessful&&it.success}?.data?.takeIf{matches(r,it,k)}?.let{ArrangementState(false,receipt=it)};code=v.code()}
   return if(confirmed!=null&&active(r)&&scope==sc&&save(sc,k,null))confirmed else s.copy(busy=false,error=null,info=if(code==404)"not_found" else "pending")
 }
}
