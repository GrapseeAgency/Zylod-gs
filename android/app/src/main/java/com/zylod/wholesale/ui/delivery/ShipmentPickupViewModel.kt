package com.zylod.wholesale.ui.delivery

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import java.util.UUID

@Serializable internal data class PickupPending(val key:String,val terms:PickupSelection)
internal data class PickupState(val busy:Boolean=true,val error:Int?=null,val query:String="",val district:String="",val directory:PickupDirectory?=null,
 val offers:PickupOffers?=null,val history:PickupFilings?=null,val pending:PickupPending?=null,val receipt:PickupFiling?=null,val message:String?=null,val detailPoint:CollectionPoint?=null)
internal class ShipmentPickupViewModel(private val ctx:Context):ViewModel(){
 private val m=MutableStateFlow(PickupState());val state=m.asStateFlow()
 private var job:Job?=null;private var generation=0;private var route:ShipmentRoute?=null;private var origin="";private var token:String?=null
 private var wire:PickupApi?=null;private var scope="";private val prefs get()=ZylodApp.instance.securePrefs
 private companion object{val lock=Any()}
 fun active(r:ShipmentRoute?)=route==r&&origin.isNotBlank()&&origin==ServerConfig.cached(ctx)?.trimEnd('/')&&(r==null||token!=null&&SessionManager.token()==token)
 private suspend fun record(sc:String,old:PickupPending?,next:PickupPending?)=withContext(Dispatchers.IO){synchronized(lock){
    val stored=prefs.getString(sc,null)?.let{Json.decodeFromString<PickupPending>(it)}
    if(old!=stored)false else if(next==null)prefs.edit().remove(sc).commit()else prefs.edit().putString(sc,Json.encodeToString(PickupPending.serializer(),next)).commit()
 }}
 private fun code(r:retrofit2.Response<*>)=runCatching{Json.parseToJsonElement(r.errorBody()?.string().orEmpty()).jsonObject["code"]?.jsonPrimitive?.content}.getOrNull()
 fun load(r:ShipmentRoute?,q:String="",d:String=""){
    val n=++generation;job?.cancel();route=r;wire=null;scope="";origin="";token=if(r==null)null else SessionManager.token()
    val query=q.take(100);val district=d.take(80);m.value=PickupState(query=query,district=district)
    job=viewModelScope.launch{try{
        val b=ServerConfig.resolve(ctx).trimEnd('/');if(n!=generation)return@launch;origin=b
        if(r==null){val a=pickupWire(b).create(PickupApi::class.java);wire=a;val res=a.directory(query.trim().ifEmpty{null},district.trim().ifEmpty{null},null);if(!active(null)||n!=generation)return@launch
            val data=res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.valid(null)}?.data
            m.value=PickupState(false,if(data==null)if(res.isSuccessful)502 else res.code()else null,query,district,directory=data);return@launch}
        val t=token?:run{m.value=PickupState(false,401);return@launch};val sub=r.shipment?:run{m.value=PickupState(false,422);return@launch}
        if(!active(r))return@launch
        val h=pickupWire(b,t){active(r)&&token==t};val me=h.create(ProfileApi::class.java).me();if(!active(r)||n!=generation)return@launch
        val u=me.body()?.takeIf{me.isSuccessful&&it.success}?.data
        if(u==null||u.id.isBlank()||u.userType!="buyer"){m.value=PickupState(false,if(!me.isSuccessful)me.code()else 403);return@launch}
        val a=h.create(PickupApi::class.java);wire=a;val sc="buyer-pickup-v1:"+checkoutAttemptScope(b,u.id)+":"+r.order+":"+sub;scope=sc
        val old=withContext(Dispatchers.IO){synchronized(lock){prefs.getString(sc,null)?.let{Json.decodeFromString<PickupPending>(it)}}}
        if(n!=generation||!active(r))return@launch
        if(old!=null){require(UUID.fromString(old.key).toString()==old.key&&old.terms.subOrderId==sub);m.value=PickupState(false,pending=old);return@launch}
        val res=a.offers(r.order,sub,null);if(n!=generation||!active(r))return@launch
        val data=res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.valid(r,null)}?.data
        m.value=PickupState(false,if(data==null)if(res.isSuccessful)502 else res.code()else null,offers=data)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation)m.value=m.value.copy(busy=false,error=503)}}
 }
 /** A displayed public address must survive a fresh filtered read. No locally cached
  * warehouse is substituted if the operator withdraws the point/change of district. */
 fun openPublic(p:CollectionPoint){
    val s=m.value;val a=wire?:return;val n=generation
    if(!active(null)||s.busy||s.directory?.items?.none{it.id==p.id}!=false)return
    m.value=s.copy(busy=true,detailPoint=null,message=null)
    job=viewModelScope.launch{try{var c:String?=null;val seen=mutableSetOf<String>();var found:CollectionPoint?=null;var enabled=true
       do{val res=a.directory(p.name,p.district,c,50,p.supplier.id);val page=requireNotNull(res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.valid(c)}?.data)
          found=page.items.singleOrNull{it.id==p.id&&it.supplier.id==p.supplier.id};enabled=page.enabled;c=page.nextCursor
          if(c!=null&&!seen.add(c))error("invalid directory continuation")
       }while(found==null&&enabled&&c!=null)
       if(n==generation&&active(null)){val current=requireNotNull(s.directory);m.value=s.copy(busy=false,detailPoint=found,message=if(found==null)"point_gone"else null,
           directory=if(!enabled)current.copy(enabled=false,items=emptyList(),nextCursor=null)else current.copy(items=current.items.mapNotNull{if(it.id==p.id)found else it}))}
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation&&active(null))m.value=s.copy(busy=false,detailPoint=null,message="read_failed")}}
 }
 fun more(r:ShipmentRoute?,history:Boolean=false){
    val s=m.value;val a=wire?:return;val n=generation;if(!active(r)||s.busy||s.pending!=null)return
    m.value=s.copy(busy=true,message=null)
    job=viewModelScope.launch{try{
        val v=when{
            r==null->{val dir=requireNotNull(s.directory);val c=requireNotNull(dir.nextCursor);val res=a.directory(s.query.trim().ifEmpty{null},s.district.trim().ifEmpty{null},c)
               val next=requireNotNull(res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.valid(c)}?.data)
               if(!next.enabled)s.copy(directory=next)else{require(next.items.none{x->dir.items.any{it.id==x.id}});s.copy(directory=next.copy(items=dir.items+next.items))}}
            history->{val previous=s.history;val c=previous?.nextCursor;val res=a.history(r.order,requireNotNull(r.shipment),c=c)
               val data=requireNotNull(res.body()?.takeIf{res.isSuccessful&&it.success}?.data)
               val prior=previous?.items.orEmpty();require(data.orderId==r.order&&data.subOrderId==r.shipment&&data.items.all{it.valid(r)}&&data.items.distinctBy{it.id}.size==data.items.size&&data.items.none{x->prior.any{it.id==x.id}}&&(data.nextCursor==null||data.nextCursor!=c))
               s.copy(history=data.copy(items=prior+data.items))}
            else->{val os=requireNotNull(s.offers);val c=requireNotNull(os.nextCursor);val res=a.offers(r.order,requireNotNull(r.shipment),c)
               val data=requireNotNull(res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.valid(r,c)}?.data)
               if(data.currentSelection!=os.currentSelection||data.capabilities!=os.capabilities){if(n==generation&&active(r))load(r);return@launch}
               require(data.offers.none{x->os.offers.any{it.offerId==x.offerId}});s.copy(offers=data.copy(offers=os.offers+data.offers))}
        }
        if(n==generation&&active(r))m.value=v.copy(busy=false,message=null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation&&active(r))m.value=s.copy(busy=false,message="read_failed")}}
 }
 fun select(r:ShipmentRoute,v:PickupSelection){
    val s=m.value;val a=wire?:return;val n=generation;val sc=scope;val sub=r.shipment?:return;val os=s.offers?:return
    if(!active(r)||s.busy||s.pending!=null||!os.capabilities.canSelect||os.offers.none{it.valid()&&it.terms(sub,os.currentSelection?.id)==v})return
    m.value=s.copy(busy=true)
    job=viewModelScope.launch{try{val k=PickupPending(UUID.randomUUID().toString(),v);if(!record(sc,null,k)){if(n==generation&&active(r))load(r);return@launch}
        if(n!=generation||!active(r))return@launch;m.value=PickupState(true,pending=k)
        val res=try{a.file(r.order,k.key,v)}catch(e:CancellationException){throw e}catch(_:Exception){null};if(n!=generation||!active(r))return@launch
        val f=res?.body()?.takeIf{res.isSuccessful&&it.success&&it.data.matches(r,v)}?.data
        if(f!=null&&record(sc,k,null)){m.value=PickupState(false,receipt=f);return@launch}
        if(res!=null&&res.code() in setOf(400,403,404,409,503)&&code(res) in setOf("CURRENT_PICKUP_SELECTION_CHANGED","PICKUP_PREFERENCE_ALREADY_RECORDED","PICKUP_OFFER_CHANGED","PICKUP_POINT_CHANGED","PICKUP_SHIPMENT_NOT_ELIGIBLE","PICKUP_OPERATOR_NOT_CONFIGURED","PICKUP_DISPATCH_ALREADY_RECORDED","PICKUP_SUPPLIER_NOT_AVAILABLE")&&record(sc,k,null)){m.value=PickupState(false,error=409,message="changed");return@launch}
        m.value=PickupState(false,pending=k);recover(r)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation&&active(r))m.value=m.value.copy(busy=false,error=503)}}
 }
 fun retryExact(r:ShipmentRoute){
    val s=m.value;val k=s.pending?:return;val a=wire?:return;val sc=scope;val n=generation
    if(!active(r)||s.busy||s.message!="not_found")return
    m.value=s.copy(busy=true,message=null)
    job=viewModelScope.launch{try{val res=a.file(r.order,k.key,k.terms);if(n!=generation||!active(r))return@launch
       val f=res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.matches(r,k.terms)}?.data
       if(f!=null&&record(sc,k,null))m.value=PickupState(false,receipt=f)
       else if(res.code()==409&&code(res) in setOf("CURRENT_PICKUP_SELECTION_CHANGED","PICKUP_PREFERENCE_ALREADY_RECORDED","PICKUP_OFFER_CHANGED","PICKUP_POINT_CHANGED")&&record(sc,k,null))m.value=PickupState(false,error=409,message="changed")
       else m.value=s.copy(busy=false,message=null)
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation&&active(r))m.value=s.copy(busy=false,message="read_failed")}}
 }
 fun recover(r:ShipmentRoute){
    val s=m.value;val k=s.pending?:return;val a=wire?:return;val n=generation;val sc=scope;if(!active(r)||s.busy)return
    m.value=s.copy(busy=true)
    job=viewModelScope.launch{try{val res=a.original(r.order,requireNotNull(r.shipment),k.key);if(n!=generation||!active(r))return@launch
        val f=res.body()?.takeIf{res.isSuccessful&&it.success&&it.data.matches(r,k.terms)}?.data
        if(f!=null&&record(sc,k,null))m.value=PickupState(false,receipt=f)else m.value=s.copy(busy=false,error=null,message=if(res.code()==404&&code(res)=="PICKUP_SELECTION_NOT_FOUND")"not_found"else "read_failed")
    }catch(e:CancellationException){throw e}catch(_:Exception){if(n==generation&&active(r))m.value=s.copy(busy=false,message="read_failed")}}
 }
}
