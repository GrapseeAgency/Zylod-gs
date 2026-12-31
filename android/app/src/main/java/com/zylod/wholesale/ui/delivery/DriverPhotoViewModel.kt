package com.zylod.wholesale.ui.delivery
import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable internal data class DriverPhotoAttempt(val key:String,val assignment:String)
internal data class PrivatePhotoState(val busy:Boolean=true,val error:Int?=null,val book:PhotoIndex?=null,val pending:DriverPhotoAttempt?=null,
 val filed:DriverPhoto?=null,val selected:DriverPhoto?=null,val pixels:ByteArray?=null,val reason:String?=null)
internal class DriverPhotoViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(PrivatePhotoState());val state=m.asStateFlow();private var gen=0;private var task:Job?=null
 private var viewing=false
 private var session:String?=null;private var base="";private var scope="";private var role="";private var port:DriverPhotoApi?=null;private var route:ShipmentRoute?=null
 private val prefs=ctx.getSharedPreferences("driver_photo_opaque_journal_v1",Context.MODE_PRIVATE)
 private companion object{val lock=Any()}
 fun active(r:ShipmentRoute)=route==r&&session!=null&&session==SessionManager.token()&&ServerConfig.cached(ctx)?.trimEnd('/')==base
 private suspend fun set(scope:String,prior:DriverPhotoAttempt?,next:DriverPhotoAttempt?)=withContext(Dispatchers.IO){synchronized(lock){
  val old=prefs.getString(scope,null)?.let{Json.decodeFromString<DriverPhotoAttempt>(it)}
  if(old!=prior)false else if(next==null)prefs.edit().remove(scope).commit()else prefs.edit().putString(scope,Json.encodeToString(DriverPhotoAttempt.serializer(),next)).commit()
 }}
 fun load(r:ShipmentRoute){
   viewing=false;task?.cancel();val n=++gen;session=SessionManager.token();route=r;base="";scope="";role="";port=null;m.value=PrivatePhotoState()
   val t=session?:run{m.value=PrivatePhotoState(false,401);return};val sub=r.shipment?:run{m.value=PrivatePhotoState(false,400);return}
   task=viewModelScope.launch{try{
     val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=gen||SessionManager.token()!=t)return@launch;base=b
     val w=pinnedPaymentWire(b,t);val me=w.create(ProfileApi::class.java).me();if(!active(r)||n!=gen)return@launch
     val u=me.body()?.takeIf{me.isSuccessful&&it.success}?.data
     if(u==null||u.id.isBlank()||u.userType !in setOf("buyer","driver")){m.value=PrivatePhotoState(false,if(!me.isSuccessful)me.code()else 403);return@launch}
     val s=checkoutAttemptScope(b,u.id)+":"+r.order+":"+sub;val k=withContext(Dispatchers.IO){synchronized(lock){prefs.getString(s,null)?.let{Json.decodeFromString<DriverPhotoAttempt>(it)}}}
     if(!active(r)||n!=gen)return@launch;scope=s;role=u.userType.orEmpty();port=w.create(DriverPhotoApi::class.java)
     if(k!=null){require(role=="driver"&&UUID.fromString(k.key).toString()==k.key&&k.assignment.isNotBlank());m.value=PrivatePhotoState(false,pending=k);return@launch}
     val v=port!!.index(r.order,sub);val d=v.body()?.takeIf{v.isSuccessful&&it.success}?.data?.takeIf{it.checked(r,role)};if(active(r)&&n==gen)m.value=if(d!=null)PrivatePhotoState(false,book=d)else PrivatePhotoState(false,if(v.isSuccessful)502 else v.code())
   }catch(e:CancellationException){throw e}catch(_:Exception){if(n==gen)m.value=PrivatePhotoState(false,503)}}
 }
 private fun use(r:ShipmentRoute,work:suspend(DriverPhotoApi,PrivatePhotoState)->PrivatePhotoState){
  val n=gen;val api=port?:return;val last=m.value;if(last.busy||!active(r))return
  m.value=last.copy(busy=true,error=null,pixels=null);task=viewModelScope.launch{try{val fresh=work(api,last);if(active(r)&&n==gen)m.value=fresh}
    catch(e:CancellationException){throw e}catch(_:Exception){if(active(r)&&n==gen)m.value=m.value.copy(busy=false,error=503)}}
 }
 fun open(r:ShipmentRoute,p:DriverPhoto)=use(r){a,s->
    if(p !in s.book?.assets.orEmpty())return@use s
    val grant=p.grant(r,System.currentTimeMillis())?:return@use s.copy(selected=p,pixels=null,reason="grant")
    viewing=true;val v=a.bytes(r.order,p.id,r.shipment!!,grant)
    if(!v.isSuccessful){v.errorBody()?.close();return@use s.copy(selected=p,pixels=null,reason=if(v.code()==403)"grant" else "content")}
    val d=withContext(Dispatchers.IO){v.body()?.let(p::readContent)}
    s.copy(selected=p,pixels=d,reason=if(d==null)"content" else null)
 }
 fun hidePrivateImage(r:ShipmentRoute){
    if(!active(r))return;val s=m.value
    if(viewing||s.selected!=null){if(viewing&&s.busy){task?.cancel();gen++};viewing=false;m.value=s.copy(busy=false,selected=null,pixels=null,reason=null)}
 }
 fun file(r:ShipmentRoute,assignment:String,note:String,jpeg:ByteArray)=use(r){a,s->
    viewing=false
    val b=s.book?:return@use s
    if(!b.checked(r,role)||role!="driver"||!b.capabilities.canUpload||b.assignmentId!=assignment||s.pending!=null||note.length>200||jpeg.size !in 1..maxPrivatePhotoBytes)return@use s
    val k=DriverPhotoAttempt(UUID.randomUUID().toString(),assignment);val sc=scope
    if(!set(sc,null,k))return@use PrivatePhotoState(false,503,reason="journal");if(!active(r)||scope!=sc)return@use PrivatePhotoState(false,pending=k)
    m.value=PrivatePhotoState(true,pending=k);val type="text/plain".toMediaType()
    val v=a.file(r.order,r.shipment!!,k.key,assignment.toRequestBody(type),note.trim().toRequestBody(type),MultipartBody.Part.createFormData("file","private-shipment.jpg",jpeg.toRequestBody("image/jpeg".toMediaType())))
    val data=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
    if(!active(r)||scope!=sc)return@use PrivatePhotoState(false,pending=k)
    if(data!=null&&data.originalFor(r,assignment,note.trim())&&set(sc,k,null))return@use PrivatePhotoState(false,filed=data)
    val code=runCatching{Json.parseToJsonElement(v.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
    if(code in setOf("PHOTO_TOO_LARGE","INVALID_IMAGE","IMAGE_COULD_NOT_BE_READ","CURRENT_DRIVER_REQUIRED","DRIVER_PHOTOS_NOT_CONFIGURED","FILING_LIMIT_REACHED","INVALID_PHOTO_FORM")&&v.code() in setOf(413,422,403,503,409)&&set(sc,k,null))return@use PrivatePhotoState(false,v.code(),reason="not_filed")
    PrivatePhotoState(false,pending=k)
 }
 fun recover(r:ShipmentRoute)=use(r){a,s->
   val p=s.pending?:return@use s;val sc=scope;val v=a.original(r.order,r.shipment!!,p.key);val d=v.body()?.takeIf{v.isSuccessful&&it.success}?.data
   if(!active(r)||scope!=sc)return@use s
   if(d!=null&&d.originalFor(r,p.assignment,null)&&set(sc,p,null))PrivatePhotoState(false,filed=d)
   else s.copy(error=null,reason=if(v.code()==404)"not_recorded" else "pending")
 }
}
