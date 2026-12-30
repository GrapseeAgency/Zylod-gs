package com.zylod.wholesale.ui.pdp

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.cart.CartStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import java.util.UUID

internal data class CompanionRow(
    val identity:CompanionIdentity,val product:ProductDetailDto?=null,val wire:JsonObject?=null,
    val picked:Boolean=false,val variant:String?=null,val input:String="",
){
    val line:PdpCartLine? get()=product?.let{reviewedPdpLine(it,wire,input,variant)}
}
internal data class CompanionState(
    val anchor:String="",val origin:String="",val loading:Boolean=true,val failed:Boolean=false,
    val rows:List<CompanionRow> = emptyList(),val review:List<PdpCartLine>?=null,
    val working:Boolean=false,val pending:CompanionAttempt?=null,val notFound:Boolean=false,
    val journalError:Boolean=false,val blockedBySingle:Boolean=false,val singleProduct:String?=null,
    val receipt:List<Pair<PdpCartLine,PdpCartResult>>?=null,val historical:Boolean=false,
    val needsLogin:Boolean=false,val message:String?=null,
){
    val ready:Boolean get()=!loading&&!failed&&!working&&pending==null&&!journalError&&!blockedBySingle&&
        rows.any{it.picked}&&rows.filter{it.picked}.all{it.line!=null}
}
internal class CompanionCartViewModel(private val context:Context):ViewModel(){
    private val _state=MutableStateFlow(CompanionState())
    val state:StateFlow<CompanionState> = _state
    private val journal=CompanionCartJournal(context)
    private var load:Job?=null

    fun load(anchor:String){
        if(_state.value.working)return
        load?.cancel()
        val old=_state.value.takeIf{it.anchor==anchor}
        _state.value=(old?:CompanionState()).copy(anchor=anchor,loading=true,failed=false,review=null,message=null,pending=null,receipt=null,blockedBySingle=false,journalError=false,singleProduct=null)
        if(anchor.isBlank()){_state.update{it.copy(loading=false,failed=true)};return}
        load=viewModelScope.launch{
            try{
                val origin=ServerConfig.resolve(context)
                val scope=pdpCartScope(origin)
                var journalError=false
                val pending=scope?.let{try{journal.stored(it)}catch(e:CancellationException){throw e}catch(_:Exception){journalError=true;null}}
                val single=scope?.let{try{PdpCartJournal(context).stored(it)}catch(e:CancellationException){throw e}catch(_:Exception){journalError=true;null}}
                if(scope!=null&&!pdpCartScopeCurrent(context,scope))return@launch
                _state.update{it.copy(origin=origin,pending=pending,blockedBySingle=single!=null,singleProduct=single?.line?.productId,journalError=journalError,receipt=null)}
                val service=ApiClient.retrofit(origin)
                val result=service.create(NativeCompanionApi::class.java).related(anchor)
                val ids=result.body()?.takeIf{result.isSuccessful&&it.success}?.data?.checkedIdentities(anchor)
                if(ids==null){_state.update{it.copy(loading=false,failed=true,rows=emptyList())};return@launch}
                val catalog=service.create(NativeSampleFilingApi::class.java)
                val rows=coroutineScope{ids.map{identity->async{
                    val response=try{catalog.listing(identity.id)}catch(e:CancellationException){throw e}catch(_:Exception){null}
                    val wire=response?.body()?.takeIf{response.isSuccessful&&it.success}?.data?.takeIf{it.wireText("id")==identity.id}
                    val product=wire?.let{runCatching{ApiClient.json.decodeFromJsonElement(ProductDetailDto.serializer(),it)}.getOrNull()}
                    val prior=old?.rows?.firstOrNull{it.identity.id==identity.id}
                    CompanionRow(identity,product,wire,prior?.picked==true,
                        prior?.variant?.takeIf{id->product?.selectedVariant(id)!=null},
                        prior?.input?:product?.moq?.let(::exactQuantityText).orEmpty())
                }}.map{it.await()}}
                if(scope!=null&&!pdpCartScopeCurrent(context,scope))return@launch
                _state.update{it.copy(rows=rows,loading=false,failed=false)}
            }catch(e:CancellationException){throw e}catch(_:Exception){_state.update{it.copy(loading=false,failed=true)}}
        }
    }
    fun select(ids:Set<String>){
        if(_state.value.working||_state.value.pending!=null)return
        _state.update{it.copy(rows=it.rows.map{r->r.copy(picked=r.identity.id in ids&&r.product!=null)},review=null,receipt=null)}
    }
    fun updateLine(id:String,variant:String?=null,quantity:String?=null){
        if(_state.value.working||_state.value.pending!=null)return
        _state.update{it.copy(rows=it.rows.map{r->if(r.identity.id!=id)r else{
            if(quantity!=null)r.copy(input=normalizedQuantityInput(quantity).take(32))
            else if(variant!=null&&r.product?.selectedVariant(variant)!=null)r.copy(variant=variant) else r
        }},review=null)}
    }
    fun review(){
        val s=_state.value
        if(!s.ready)return
        val selected=s.rows.filter{it.picked}.map{it.line?:return}
        _state.update{it.copy(review=selected,receipt=null,message=null)}
    }
    fun cancelReview(){if(!_state.value.working)_state.update{it.copy(review=null)}}
    fun consumeLogin(){_state.update{it.copy(needsLogin=false)}}
    fun submit(){
        val s=_state.value
        val reviewed=s.review?:return
        if(!s.ready||s.working)return
        val actual=s.rows.filter{it.picked}.map{it.line?:return}
        if(actual.size!=reviewed.size||!actual.zip(reviewed).all{(a,b)->a.sameReview(b)}){
            _state.update{it.copy(review=null,message="review_changed")};return
        }
        if(SessionManager.token()==null){_state.update{it.copy(needsLogin=true)};return}
        val scope=pdpCartScope(s.origin)?:run{_state.update{it.copy(message="buyer_required")};return}
        action(scope,CompanionAttempt(UUID.randomUUID().toString(),s.anchor,reviewed),false,false)
    }
    fun recover(){
        val s=_state.value;val attempt=s.pending?:return;val scope=pdpCartScope(s.origin)?:return
        action(scope,attempt,true,true)
    }
    fun retry(){
        val s=_state.value;val attempt=s.pending?:return;val scope=pdpCartScope(s.origin)?:return
        if(s.notFound)action(scope,attempt,false,true)
    }
    private fun action(scope:PdpCartScope,attempt:CompanionAttempt,recover:Boolean,existing:Boolean){
        if(_state.value.working||!pdpCartScopeCurrent(context,scope))return
        val keys=attempt.lines.map{it.productId+"::"+(it.variantId?:"null")}
        val acquired=mutableListOf<String>()
        for(key in keys){if(CartStore.serverAddInFlight.add(key))acquired.add(key)else{
            acquired.forEach{CartStore.serverAddInFlight.remove(it)};_state.update{it.copy(message="line_busy")};return
        }}
        _state.update{it.copy(working=true,notFound=false,message=null)}
        viewModelScope.launch{
            try{
                val saved=if(existing)journal.stored(scope)else journal.reserve(scope,attempt)
                if(!pdpCartScopeCurrent(context,scope))return@launch
                if(saved==null||saved.key!=attempt.key){_state.update{it.copy(pending=saved,message="recover_first")};return@launch}
                _state.update{it.copy(pending=saved)}
                val response=ApiClient.retrofit(scope.base).create(NativePdpCartApi::class.java)
                    .submit(saved.key,PdpCartRequest(saved.lines,if(recover)true else null))
                if(!pdpCartScopeCurrent(context,scope))return@launch
                if(!response.isSuccessful){
                    val absent=recover&&response.code()==409&&parseErrorBody(response.errorBody()).code=="bulk_cart_filing_not_found"
                    _state.update{it.copy(notFound=absent,message=if(absent)"not_found" else "recover_first")};return@launch
                }
                val body=response.body()
                val rows=body?.checkedCompanionResults(saved)
                if(rows==null){_state.update{it.copy(message="recover_first")};return@launch}
                val cleared=journal.clear(scope,saved.key)
                if(!pdpCartScopeCurrent(context,scope))return@launch
                val updated=try{ApiClient.cartApi(scope.base).getCart().body()?.takeIf{it.success}?.data?.suppliers
                    ?.flatMap{supplier->supplier.items.mapNotNull{it.toCartItemData(supplier.supplierName.orEmpty())}}}
                    catch(e:CancellationException){throw e}catch(_:Exception){null}
                if(!pdpCartScopeCurrent(context,scope))return@launch
                val accepted=rows.filter{it.status!="rejected"}.map{it.productId to it.variantId}.toSet()
                updated?.filter{it.mergeKey in keys}?.forEach{CartStore.upsertServerLine(it,scope.storage)}
                _state.update{state->state.copy(pending=if(cleared)null else saved,review=null,
                    receipt=saved.lines.zip(rows),historical=body?.replayed==true,rows=state.rows.map{r->
                        if((r.identity.id to r.variant) in accepted)r.copy(picked=false)else r
                    },message=if(cleared)null else "recover_first")}
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(pdpCartScopeCurrent(context,scope)){
                    var journalError=false
                    val saved=try{journal.stored(scope)}catch(e:CancellationException){throw e}catch(_:Exception){journalError=true;null}
                    val single=try{PdpCartJournal(context).stored(scope)}catch(e:CancellationException){throw e}catch(_:Exception){journalError=true;null}
                    _state.update{it.copy(pending=saved,journalError=journalError,blockedBySingle=single!=null,singleProduct=single?.line?.productId,message=if(saved!=null)"recover_first" else "prepare_failed")}
                }
            }finally{
                acquired.forEach{CartStore.serverAddInFlight.remove(it)}
                if(pdpCartScopeCurrent(context,scope))_state.update{it.copy(working=false)}
                else _state.value=CompanionState(loading=false,failed=true,message="session_changed")
            }
        }
    }
}
