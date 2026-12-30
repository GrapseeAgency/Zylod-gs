package com.zylod.wholesale.ui.pdp

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import java.util.UUID

internal data class BulkRfqState(
    val key:String="",val origin:String="",val draftOwner:String?=null,val loading:Boolean=true,val error:Boolean=false,
    val product:ProductDetailDto?=null,val wire:JsonObject?=null,val variant:String?=null,val quantity:String="",
    val description:String="",val city:String="",val deadline:String="",val review:BulkRfqRequest?=null,
    val pending:BulkRfqAttempt?=null,val journalError:Boolean=false,val notFound:Boolean=false,
    val filing:Boolean=false,val auth:Boolean=false,val message:String?=null,
    val receipt:BulkRfqRecord?=null,val replayed:Boolean=false,
){
    val request:BulkRfqRequest? get()=product?.let{reviewedBulkRfq(it,wire,variant,quantity,description,city,deadline)}
    val ready:Boolean get()=!loading&&!error&&!filing&&!journalError&&pending==null&&request!=null
}

private class BulkRfqJournal{
    private companion object{val gate=Mutex();const val KEY="native_bulk_rfq_"}
    private val prefs get()=ZylodApp.instance.securePrefs
    suspend fun stored(scope:PdpCartScope):BulkRfqAttempt?=withContext(Dispatchers.IO){
        prefs.getString(KEY+scope.storage,null)?.let{ApiClient.json.decodeFromString(BulkRfqAttempt.serializer(),it)}
    }
    suspend fun reserve(scope:PdpCartScope,attempt:BulkRfqAttempt):BulkRfqAttempt=gate.withLock{
        stored(scope)?:run{
            check(withContext(Dispatchers.IO){prefs.edit().putString(KEY+scope.storage,ApiClient.json.encodeToString(BulkRfqAttempt.serializer(),attempt)).commit()})
            attempt
        }
    }
    suspend fun clear(scope:PdpCartScope,key:String):Boolean=gate.withLock{
        val old=stored(scope)
        when{old==null->true;old.key!=key->false;else->withContext(Dispatchers.IO){prefs.edit().remove(KEY+scope.storage).commit()}}
    }
}

internal class BulkRfqViewModel(private val context:Context):ViewModel(){
    private val _state=MutableStateFlow(BulkRfqState())
    val state:StateFlow<BulkRfqState> = _state
    private val journal=BulkRfqJournal()
    private var load:Job?=null

    fun load(key:String,variant:String?=null,quantity:String=""){
        if(_state.value.filing)return
        load?.cancel()
        val prior=_state.value.takeIf{it.key==key}
        _state.value=(prior?:BulkRfqState(variant=variant,quantity=quantity)).copy(key=key,loading=true,error=false,
            pending=null,review=null,receipt=null,journalError=false,notFound=false)
        if(key.isBlank()){_state.update{it.copy(loading=false,error=true)};return}
        load=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context)
                val scope=pdpCartScope(base)
                var broken=false
                val pending=scope?.let{try{journal.stored(it)}catch(e:CancellationException){throw e}catch(_:Exception){broken=true;null}}
                if(scope!=null&&!pdpCartScopeCurrent(context,scope))return@launch
                _state.update{state->
                    val owner=scope?.storage
                    val clean=if(state.draftOwner!=null&&state.draftOwner!=owner)
                        state.copy(description="",city="",deadline="",quantity=quantity,variant=variant)else state
                    clean.copy(origin=base,draftOwner=owner,pending=pending,journalError=broken)
                }
                val response=ApiClient.retrofit(base).create(NativeSampleFilingApi::class.java).listing(key)
                val wire=response.body()?.takeIf{response.isSuccessful&&it.success}?.data?.takeIf{it.wireText("id")==key}
                val product=wire?.let{runCatching{ApiClient.json.decodeFromJsonElement(ProductDetailDto.serializer(),it)}.getOrNull()}
                if(scope!=null&&!pdpCartScopeCurrent(context,scope))return@launch
                _state.update{it.copy(product=product,wire=wire,loading=false,error=product==null,
                    variant=it.variant?.takeIf{id->product?.selectedVariant(id)!=null},
                    quantity=it.quantity.ifBlank{product?.moq?.let(::exactQuantityText).orEmpty()})}
            }catch(e:CancellationException){throw e}catch(_:Exception){_state.update{it.copy(loading=false,error=true)}}
        }
    }
    fun variant(id:String){if(_state.value.product?.selectedVariant(id)!=null)edit{it.copy(variant=id)}}
    fun quantity(raw:String)=edit{it.copy(quantity=normalizedQuantityInput(raw).take(32))}
    fun description(raw:String)=edit{it.copy(description=raw.take(2000))}
    fun city(raw:String)=edit{it.copy(city=raw.take(100))}
    fun deadline(raw:String)=edit{it.copy(deadline=normalizedQuantityInput(raw).take(10))}
    private fun edit(block:(BulkRfqState)->BulkRfqState){
        if(!_state.value.filing&&_state.value.pending==null)_state.update{block(it).copy(review=null,receipt=null)}
    }
    fun openReview(){val s=_state.value;if(s.ready)_state.update{it.copy(review=s.request,message=null)}}
    fun cancelReview(){if(!_state.value.filing)_state.update{it.copy(review=null)}}
    fun consumeAuth(){_state.update{it.copy(auth=false)}}
    fun submit(){
        val s=_state.value;val review=s.review?:return
        if(!s.ready||s.request!=review)return
        if(SessionManager.token()==null){_state.update{it.copy(auth=true)};return}
        val active=pdpCartScope(s.origin)?:run{_state.update{it.copy(message="buyer_required")};return}
        run(active,BulkRfqAttempt(UUID.randomUUID().toString(),review),false,false)
    }
    fun recover(){val s=_state.value;val a=s.pending?:return;val scope=pdpCartScope(s.origin)?:return;run(scope,a,true,true)}
    fun retry(){val s=_state.value;val a=s.pending?:return;val scope=pdpCartScope(s.origin)?:return;if(s.notFound)run(scope,a,true,false)}
    private fun run(scope:PdpCartScope,proposed:BulkRfqAttempt,existing:Boolean,recover:Boolean){
        if(_state.value.filing||!pdpCartScopeCurrent(context,scope))return
        _state.update{it.copy(filing=true,notFound=false,message=null)}
        viewModelScope.launch{
            try{
                val a=if(existing)journal.stored(scope)else journal.reserve(scope,proposed)
                if(!pdpCartScopeCurrent(context,scope))return@launch
                if(a==null||a.key!=proposed.key){_state.update{it.copy(pending=a,message="recover")};return@launch}
                _state.update{it.copy(pending=a)}
                val response=ApiClient.retrofit(scope.base).create(NativeBulkRfqApi::class.java)
                    .file(a.key,a.request.copy(recoverOnly=if(recover)true else null))
                if(!pdpCartScopeCurrent(context,scope))return@launch
                val body=response.body()
                val receipt=body?.takeIf{response.isSuccessful}?.checked(a)
                if(receipt!=null){
                    val clear=journal.clear(scope,a.key)
                    if(!pdpCartScopeCurrent(context,scope))return@launch
                    _state.update{it.copy(pending=if(clear)null else a,review=null,receipt=receipt,replayed=body?.replayed==true)}
                }else{
                    val error=parseErrorBody(response.errorBody())
                    when{
                        recover&&response.code()==409&&error.code=="rfq_filing_not_found"->_state.update{it.copy(notFound=true,message="not_found")}
                        !recover&&response.code()==409&&error.code=="rfq_item_changed"->{
                            val clear=journal.clear(scope,a.key)
                            _state.update{it.copy(pending=if(clear)null else a,review=null,message="changed",error=true)}
                        }
                        else->_state.update{it.copy(message="recover")}
                    }
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(pdpCartScopeCurrent(context,scope)){
                    var broken=false
                    val pending=try{journal.stored(scope)}catch(e:CancellationException){throw e}catch(_:Exception){broken=true;null}
                    _state.update{it.copy(pending=pending,journalError=broken,message=if(pending!=null)"recover"else "prepare_failed")}
                }
            }finally{
                if(pdpCartScopeCurrent(context,scope))_state.update{it.copy(filing=false)}
                else _state.value=BulkRfqState(loading=false,error=true,message="session_changed")
            }
        }
    }
}
