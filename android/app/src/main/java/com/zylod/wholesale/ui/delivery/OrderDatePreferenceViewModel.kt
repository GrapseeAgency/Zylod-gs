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
import java.time.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*

@Serializable internal data class DatePending(val key:String,val terms:DateTerms)
internal data class DatePreferenceState(val busy:Boolean=true,val error:Int?=null,val rows:List<CurrentDateRequest> = emptyList(),val name:String?=null,val eligible:Int=0,val canFile:Boolean=false,
 val pending:DatePending?=null,val receipt:OriginalDateRequest?=null,val info:String?=null,val next:String?=null,val legacyHistory:Boolean=false,val historyBusy:Boolean=false,val historyError:Boolean=false)
internal class DatePreferenceViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(DatePreferenceState());val state=m.asStateFlow()
 private var seq=0;private var job:Job?=null;private var order="";private var base="";private var token:String?=null;private var scope="";private var wire:DatePreferenceApi?=null
 private companion object{val lock=Any()};private val prefs get()=ZylodApp.instance.securePrefs
 fun active(o:String)=o==order&&token!=null&&SessionManager.token()==token&&base==ServerConfig.cached(ctx)?.trimEnd('/')
 private suspend fun set(sc:String,old:DatePending?,next:DatePending?)=withContext(Dispatchers.IO){synchronized(lock){
  val k=prefs.getString(sc,null)?.let{Json.decodeFromString<DatePending>(it)}
  if(k!=old)false else if(next==null)prefs.edit().remove(sc).commit()else prefs.edit().putString(sc,Json.encodeToString(DatePending.serializer(),next)).commit()
 }}
 private fun code(v:retrofit2.Response<*>)=runCatching{Json.parseToJsonElement(v.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 fun load(o:String){
  val n=++seq;job?.cancel();order=o;token=SessionManager.token();base="";scope="";wire=null;m.value=DatePreferenceState()
  val t=token?:run{m.value=DatePreferenceState(false,401);return}
  job=viewModelScope.launch{try{
    val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=seq||t!=SessionManager.token())return@launch;base=b
    val h=pinnedPaymentWire(b,t);val me=h.create(ProfileApi::class.java).me();if(n!=seq||!active(o))return@launch
    val u=me.body()?.takeIf{me.isSuccessful&&it.success}?.data
    if(u==null||u.id.isBlank()||u.userType!="buyer"){m.value=DatePreferenceState(false,if(!me.isSuccessful)me.code()else 403);return@launch}
    val sc="order-date-v1:"+checkoutAttemptScope(b,u.id)+":"+o;val k=withContext(Dispatchers.IO){synchronized(lock){prefs.getString(sc,null)?.let{Json.decodeFromString<DatePending>(it)}}}
    if(n!=seq||!active(o))return@launch;scope=sc;val api=h.create(DatePreferenceApi::class.java);wire=api
    if(k!=null){require(UUID.fromString(k.key).toString()==k.key);m.value=DatePreferenceState(false,pending=k);return@launch}
    val v=h.create(ShipmentReadApi::class.java).order(o);val d=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
    if(n!=seq||!active(o))return@launch
    if(d==null||!d.belongs(o,u.id)){m.value=DatePreferenceState(false,if(v.isSuccessful)502 else v.code());return@launch}
    val res=api.list(o);val page=res.body()?.takeIf{res.isSuccessful&&it.valid(null)};val rows=page?.data
    if(n!=seq||!active(o))return@launch
    if(rows==null||page==null){m.value=DatePreferenceState(false,if(res.isSuccessful)502 else res.code());return@launch}
    val eligible=d.subOrders.count{it.status in setOf("pending","confirmed","packed","shipped")}
    // Older servers can accept this POST without recognizing the request key. Probe the
    // read-only original endpoint, never send a preference when its contract is absent.
    val probe=if(eligible>0&&rows.none{it.status=="pending"})api.original(o,UUID.randomUUID().toString())else null
    val supported=probe!=null&&probe.code()==404&&code(probe)=="RESCHEDULE_FILING_NOT_FOUND"
    if(n==seq&&active(o))m.value=DatePreferenceState(false,rows=rows,name=d.orderNumber,eligible=eligible,canFile=supported,next=page.nextCursor,legacyHistory=page.hasMore==null,
       info=if(probe!=null&&!supported)"original_unavailable"else null)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq)m.value=DatePreferenceState(false,503)}}
 }
 fun older(o:String){
    val s=m.value;val cursor=s.next?:return;val api=wire?:return;val n=seq
    if(!active(o)||s.busy||s.historyBusy||s.pending!=null||s.receipt!=null)return
    m.value=s.copy(historyBusy=true,historyError=false)
    job=viewModelScope.launch{try{val res=api.list(o,cursor);if(n!=seq||!active(o))return@launch
        if(res.code() in setOf(401,403,404)){m.value=DatePreferenceState(false,res.code());return@launch}
        val p=res.body()?.takeIf{res.isSuccessful&&it.valid(cursor,s.rows.map{it.id}.toSet())}
        m.value=if(p!=null)s.copy(rows=s.rows+p.data,next=p.nextCursor,historyBusy=false,historyError=false)else s.copy(historyBusy=false,historyError=true)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq&&active(o))m.value=s.copy(historyBusy=false,historyError=true)}}
 }
 fun file(o:String,v:DateTerms){
  val a=wire?:return;val st=m.value;val n=seq;val sc=scope
  if(st.busy||st.historyBusy||!st.canFile||st.pending!=null||st.error!=null||!active(o)||dateTerms(v.requestedDate,v.window,v.instructions.orEmpty(),LocalDate.now(ZoneId.of("Asia/Dhaka")))!=v)return
  m.value=st.copy(busy=true);job=viewModelScope.launch{try{
    val k=DatePending(UUID.randomUUID().toString(),v);if(!set(sc,null,k)){if(n==seq&&active(o))m.value=DatePreferenceState(false,503,info="journal");return@launch}
    if(n!=seq||!active(o))return@launch;m.value=DatePreferenceState(true,pending=k)
    val res=a.file(o,k.key,v);val d=res.body()?.takeIf{res.isSuccessful&&it.success}?.data
    if(n!=seq||!active(o))return@launch
    if(d!=null&&d.matches(o,v)&&set(sc,k,null)){m.value=DatePreferenceState(false,receipt=d);return@launch}
    val key=code(res)
    if((res.code()==409&&key=="OTHER_PENDING_RESCHEDULE_EXISTS"||res.code() in setOf(400,422))&&set(sc,k,null)){m.value=DatePreferenceState(false,res.code(),info="not_filed");return@launch}
    m.value=DatePreferenceState(false,pending=k)
  }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq&&active(o))m.value=m.value.copy(busy=false,error=503)}}
 }
 fun recover(o:String){
   val s=m.value;val k=s.pending?:return;val a=wire?:return;val n=seq;val sc=scope;if(!active(o)||s.busy)return
   m.value=s.copy(busy=true);job=viewModelScope.launch{try{val res=a.original(o,k.key);val d=res.body()?.takeIf{res.isSuccessful&&it.success}?.data
      if(n!=seq||!active(o))return@launch
      if(d!=null&&d.matches(o,k.terms)&&set(sc,k,null))m.value=DatePreferenceState(false,receipt=d)
      else m.value=s.copy(error=null,info=if(res.code()==404&&code(res)=="RESCHEDULE_FILING_NOT_FOUND")"not_found"else "pending")
   }catch(e:CancellationException){throw e}catch(_:Exception){if(n==seq&&active(o))m.value=s.copy(error=503)}}
 }
}
