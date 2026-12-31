package com.zylod.wholesale.ui.delivery
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.json.*

internal data class ChatState(val busy:Boolean=true,val error:Int?=null,val room:AssignedRoom?=null,val history:RoomHistory?=null,val pending:ChatPending?=null,
 val retryOriginal:Boolean=false,val filed:ShipmentMessage?=null,val reason:String?=null)
internal class AssignedChatViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(ChatState());val state=m.asStateFlow();private var g=0;private var job:Job?=null;private var session:String?=null;private var base=""
 private var who="";private var role="";private var mine="";private var api:AssignedChatApi?=null;private var route:ShipmentRoute?=null
 private val prefs get()=ZylodApp.instance.securePrefs
 private companion object{val lock=Any()}
 fun active(r:ShipmentRoute)=session!=null&&session==SessionManager.token()&&base==ServerConfig.cached(ctx)?.trimEnd('/')&&route==r
 private suspend fun save(scope:String,old:ChatPending?,next:ChatPending?):Boolean=withContext(Dispatchers.IO){synchronized(lock){
    val stored=prefs.getString(scope,null)?.let{Json.decodeFromString<ChatPending>(it)}
    if(stored!=old)false else if(next==null)prefs.edit().remove(scope).commit() else prefs.edit().putString(scope,Json.encodeToString(ChatPending.serializer(),next)).commit()
 }}
 private fun code(v:retrofit2.Response<*>)=runCatching{Json.parseToJsonElement(v.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 fun load(r:ShipmentRoute){
  val n=++g;job?.cancel();route=r;base="";mine="";who="";role="";api=null;session=SessionManager.token();m.value=ChatState()
  val t=session?:run{m.value=ChatState(false,401);return};val s=r.shipment?:run{m.value=ChatState(false,400);return}
  job=viewModelScope.launch{try{
     val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=g||SessionManager.token()!=t)return@launch;base=b
     val w=pinnedPaymentWire(b,t);val z=w.create(ProfileApi::class.java).me();if(n!=g||!active(r))return@launch
     val u=z.body()?.takeIf{z.isSuccessful&&it.success}?.data
     if(u==null||u.userType !in setOf("buyer","driver")||u.id.isBlank()){m.value=ChatState(false,if(!z.isSuccessful)z.code()else 403);return@launch}
     val scope="private-chat-v1:"+checkoutAttemptScope(b,u.id)+":"+r.order+":"+s
     val saved=withContext(Dispatchers.IO){synchronized(lock){prefs.getString(scope,null)?.let{Json.decodeFromString<ChatPending>(it)}}}
     if(n!=g||!active(r))return@launch
     if(saved!=null)require(UUID.fromString(saved.key).toString()==saved.key&&saved.command.subOrderId==s&&saved.command.expectedAssignmentId.isNotBlank()&&saved.command.text.length in 1..1600)
     role=u.userType.orEmpty();who=u.id;mine=scope;api=w.create(AssignedChatApi::class.java);if(saved!=null){m.value=ChatState(false,pending=saved);return@launch}
     val v=api!!.room(r.order,s);if(n!=g||!active(r))return@launch;val data=v.body()?.takeIf{v.isSuccessful&&it.success}?.data?.takeIf{it.checked(r,role)}
     m.value=if(data!=null)ChatState(false,room=data)else ChatState(false,if(v.isSuccessful)502 else v.code())
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==g)m.value=ChatState(false,503)}}
 }
 private fun context(r:ShipmentRoute):Boolean=active(r)&&mine.isNotBlank()&&who.isNotBlank()&&api!=null
 private fun call(r:ShipmentRoute,body:suspend(AssignedChatApi,ChatState)->ChatState){
   val prior=m.value;val n=g;val a=api?:return;if(prior.busy||!context(r))return
   m.value=prior.copy(busy=true,error=null);job=viewModelScope.launch{try{val result=body(a,prior);if(n==g&&active(r))m.value=result}
    catch(e:CancellationException){throw e}catch(_:Exception){if(n==g&&active(r))m.value=m.value.copy(busy=false,error=503)}}
 }
 fun room(r:ShipmentRoute,aId:String?=null,more:Boolean=false)=call(r){api,s->
   val prev=s.room;val ship=requireNotNull(r.shipment);if(s.pending!=null||more&&(prev==null||prev.nextCursor==null))return@call s
   val wanted=if(more)prev?.assignmentId else aId;val v=api.room(r.order,ship,wanted,if(more)prev?.nextCursor else null)
   val data=v.body()?.takeIf{v.isSuccessful&&it.success}?.data?.takeIf{it.checked(r,role,wanted)}
   if(data==null)s.copy(error=if(v.isSuccessful)502 else v.code())
   else if(more&&prev!=null&&(data.conversationId!=prev.conversationId||data.nextCursor!=null&&data.nextCursor==prev.nextCursor))s.copy(error=409)
   else ChatState(false,room=if(more&&prev!=null)data.copy(messages=(prev.messages+data.messages).distinctBy{it.id})else data)
 }
 fun history(r:ShipmentRoute,more:Boolean=false)=call(r){a,s->
   if(s.pending!=null||more&&s.history?.nextCursor==null)return@call s
   val v=a.history(r.order,r.shipment!!,cursor=if(more)s.history?.nextCursor else null);val d=v.body()?.takeIf{v.isSuccessful&&it.success}?.data?.takeIf{it.checked(r)}
   if(d==null)s.copy(error=if(v.isSuccessful)502 else v.code())
   else if(more&&d.nextCursor!=null&&d.nextCursor==s.history?.nextCursor)s.copy(error=409)
   else ChatState(false,history=if(more)d.copy(items=(s.history!!.items+d.items).distinctBy{it.conversationId})else d)
 }
 fun send(r:ShipmentRoute,text:String)=call(r){a,s->
   if(s.pending!=null)return@call s;val cmd=s.room?.takeIf{it.checked(r,role)}?.command(text)?:return@call s
   val p=ChatPending(UUID.randomUUID().toString(),cmd);val scope=mine
   if(!save(scope,null,p))return@call ChatState(false,503,reason="journal")
   if(!context(r))return@call ChatState(false,pending=p);m.value=ChatState(true,pending=p)
   write(r,a,p,scope)
 }
 private suspend fun write(r:ShipmentRoute,a:AssignedChatApi,p:ChatPending,scope:String):ChatState{
    val v=a.send(r.order,p.key,p.command);val data=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
    if(!context(r)||mine!=scope)return ChatState(false,pending=p)
    if(data!=null&&data.originalOf(r,role,p.command)&&save(scope,p,null))return ChatState(false,filed=data)
    if(v.code()==409&&code(v)=="DELIVERY_ASSIGNMENT_CHANGED"&&save(scope,p,null))return ChatState(false,409,reason="changed")
    return ChatState(false,pending=p)
 }
 fun recover(r:ShipmentRoute)=call(r){a,s->
    val p=s.pending?:return@call s;val scope=mine
    val v=a.original(r.order,r.shipment!!,p.key);val d=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
    if(!context(r)||mine!=scope)return@call s
    if(d!=null&&d.originalOf(r,role,p.command)&&save(scope,p,null))ChatState(false,filed=d)
    else s.copy(error=null,retryOriginal=v.code()==404&&code(v)=="DELIVERY_MESSAGE_NOT_FOUND",reason="check")
 }
 fun resendOriginal(r:ShipmentRoute)=call(r){a,s->
   val p=s.pending?:return@call s;if(!s.retryOriginal)return@call s
   // Same immutable text, assignment and key, never a new filing for a replacement driver.
   write(r,a,p,mine)
 }
}
