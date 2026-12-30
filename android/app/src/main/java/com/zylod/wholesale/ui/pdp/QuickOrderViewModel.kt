package com.zylod.wholesale.ui.pdp

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.cart.CartStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import java.util.UUID

internal data class QuickDraftLine(
    val line:PdpCartLine,val supplier:String,val code:String?=null,val option:QuickSkuOption?=null,val quotedTotal:Double?=null,val needsReview:Boolean=false,val rejectedReason:String?=null,
){
    val key:String get()=line.productId+"::"+(line.variantId?:"null")
}
internal data class QuickCandidate(
    val code:String?=null,val option:QuickSkuOption?=null,val product:ProductDetailDto?=null,val wire:JsonObject?=null,
    val variant:String?=null,val quantity:String="",val editingKey:String?=null,
){
    val line:PdpCartLine? get()=if(code!=null){
        option?.reviewedLine()?.takeIf{it.quantity==parseWholesaleQuantity(quantity)}
    }else product?.let{reviewedPdpLine(it,wire,quantity,variant)}
    val name:String get()=option?.productName?:product?.name.orEmpty()
}
internal data class QuickOrderState(
    val origin:String="",val owner:String?=null,val loading:Boolean=true,val working:Boolean=false,val error:String?=null,
    val mode:String="sku",val query:String="",val initialQty:String="",
    val skuLookup:QuickSkuLookup?=null,val names:List<QuickCatalogProduct> = emptyList(),val page:Int=1,val hasMore:Boolean=false,
    val candidate:QuickCandidate?=null,val rows:List<QuickDraftLine> = emptyList(),val review:List<PdpCartLine>?=null,
    val pending:CompanionAttempt?=null,val notFound:Boolean=false,val journalError:Boolean=false,val blockedProduct:String?=null,
    val receipt:List<Pair<PdpCartLine,PdpCartResult>>?=null,val historical:Boolean=false,val login:Boolean=false,
){
    val canEdit:Boolean get()=!loading&&!working&&pending==null&&!journalError&&blockedProduct==null
    val ready:Boolean get()=canEdit&&rows.isNotEmpty()&&rows.size<=50&&rows.none{it.needsReview}
}
internal class QuickOrderViewModel(private val context:Context):ViewModel(){
    private val _state=MutableStateFlow(QuickOrderState())
    val state:StateFlow<QuickOrderState> = _state
    private val journal=CompanionCartJournal(context)
    private var job:Job?=null

    fun start(){
        if(_state.value.working)return
        job?.cancel()
        _state.update{it.copy(loading=true,pending=null,journalError=false,blockedProduct=null,receipt=null,review=null)}
        job=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context)
                val scope=pdpCartScope(base)
                var broken=false
                val pending=scope?.let{try{journal.stored(it)}catch(e:CancellationException){throw e}catch(_:Exception){broken=true;null}}
                val single=scope?.let{try{PdpCartJournal(context).stored(it)}catch(e:CancellationException){throw e}catch(_:Exception){broken=true;null}}
                if(scope!=null&&!pdpCartScopeCurrent(context,scope))return@launch
                _state.update{old->
                    val owner=scope?.storage
                    val clean=if(old.owner!=null&&old.owner!=owner)QuickOrderState()else old
                    clean.copy(origin=base,owner=owner,pending=pending,blockedProduct=single?.line?.productId,journalError=broken,loading=false)
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){_state.update{it.copy(loading=false,journalError=true,error="unavailable")}}
        }
    }
    fun mode(value:String){if(value in setOf("sku","name")&&_state.value.canEdit)_state.update{it.copy(mode=value,query="",skuLookup=null,names=emptyList(),candidate=null,page=1,error=null)}}
    fun query(value:String){if(_state.value.canEdit)_state.update{it.copy(query=value.take(100),skuLookup=null,names=emptyList(),candidate=null,page=1,error=null)}}
    fun initialQty(value:String){if(_state.value.canEdit)_state.update{it.copy(initialQty=normalizedQuantityInput(value).take(32),skuLookup=null,names=emptyList(),candidate=null,page=1,error=null)}}
    fun search(page:Int=1){
        val s=_state.value
        if(!s.canEdit||s.query.isBlank()||page<1)return
        if(s.initialQty.isNotBlank()&&parseWholesaleQuantity(s.initialQty)?.takeIf{it<=10000}==null){_state.update{it.copy(error="quantity")};return}
        if(s.mode=="sku")findSku(s.query.trim(),s.initialQty,null,page,null)
        else findNames(s.query.trim(),page)
    }
    private fun findSku(code:String,rawQty:String,selection:QuickSkuOption?,page:Int,editing:String?){
        val s=_state.value
        if(!s.canEdit)return
        val amount=if(rawQty.isBlank())null else parseWholesaleQuantity(rawQty)?.takeIf{it<=10000}?.let(::exactQuantityText)
            ?:run{_state.update{it.copy(error="quantity")};return}
        _state.update{it.copy(working=true,error=null,skuLookup=if(selection!=null)it.skuLookup else null,candidate=if(selection!=null)it.candidate else null,names=emptyList())}
        job=viewModelScope.launch{
            try{
                val r=ApiClient.retrofit(s.origin).create(NativeQuickOrderApi::class.java)
                    .sku(code,amount,selection?.productId,selection?.variantId,selection?.supplierId,page)
                val result=r.body()?.takeIf{r.isSuccessful&&it.success}?.data
                if(result==null||!result.checked(code,page,selection)){
                    _state.update{it.copy(error=if(r.code()==404)"not_found"else "unavailable")};return@launch
                }
                if(result.state=="resolved"){
                    val line=result.line!!
                    val expected=amount?.let(::parseWholesaleQuantity)?:line.moq
                    if(line.quantity!=expected){_state.update{it.copy(error="unavailable")};return@launch}
                    val presented=line.quantity?.let(::exactQuantityText)?:rawQty
                    _state.update{it.copy(candidate=QuickCandidate(code=code,option=line,quantity=presented,editingKey=editing),skuLookup=null,page=1,hasMore=false)}
                }else _state.update{it.copy(skuLookup=result,page=result.page,hasMore=result.hasMore)}
            }catch(e:CancellationException){throw e}catch(_:Exception){_state.update{it.copy(error="unavailable")}}
            finally{_state.update{it.copy(working=false)}}
        }
    }
    fun chooseSku(option:QuickSkuOption){
        val s=_state.value
        val match=s.skuLookup?.options?.singleOrNull{it.sameOption(option)}?:return
        findSku(s.skuLookup.querySku,s.initialQty,match,1,null)
    }
    private fun findNames(query:String,page:Int){
        val s=_state.value
        _state.update{it.copy(working=true,error=null,names=emptyList(),skuLookup=null,candidate=null)}
        job=viewModelScope.launch{
            try{
                val r=ApiClient.retrofit(s.origin).create(NativeQuickOrderApi::class.java).names(query,page=page)
                val result=r.body()?.takeIf{r.isSuccessful&&it.success}
                val rows=result?.data
                val meta=result?.pagination
                if(rows==null||meta==null||meta.page!=page||rows.size>20||
                    rows.any{it.id.isBlank()||it.name.isBlank()}||rows.map{it.id}.distinct().size!=rows.size){
                    _state.update{it.copy(error="unavailable")};return@launch
                }
                _state.update{it.copy(names=rows,page=page,hasMore=page<meta.totalPages,error=if(rows.isEmpty())"not_found"else null)}
            }catch(e:CancellationException){throw e}catch(_:Exception){_state.update{it.copy(error="unavailable")}}
            finally{_state.update{it.copy(working=false)}}
        }
    }
    fun chooseName(product:QuickCatalogProduct){
        val s=_state.value
        if(s.names.none{it.id==product.id})return
        readName(product.id,null,s.initialQty,null)
    }
    private fun readName(id:String,variant:String?,rawQty:String,editing:String?){
        val s=_state.value
        if(!s.canEdit)return
        _state.update{it.copy(working=true,error=null,candidate=null)}
        job=viewModelScope.launch{
            try{
                val r=ApiClient.retrofit(s.origin).create(NativeSampleFilingApi::class.java).listing(id)
                val wire=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?.takeIf{it.wireText("id")==id}
                val product=wire?.let{runCatching{ApiClient.json.decodeFromJsonElement(ProductDetailDto.serializer(),it)}.getOrNull()}
                if(product==null){_state.update{it.copy(error="unavailable")};return@launch}
                _state.update{it.copy(candidate=QuickCandidate(product=product,wire=wire,
                    variant=variant?.takeIf{v->product.selectedVariant(v)!=null},quantity=rawQty.ifBlank{exactQuantityText(product.moq)},editingKey=editing))}
            }catch(e:CancellationException){throw e}catch(_:Exception){_state.update{it.copy(error="unavailable")}}
            finally{_state.update{it.copy(working=false)}}
        }
    }
    fun candidateQuantity(raw:String){if(_state.value.canEdit)_state.update{it.copy(candidate=it.candidate?.copy(quantity=normalizedQuantityInput(raw).take(32)),error=null)}}
    fun candidateVariant(id:String){if(_state.value.canEdit)_state.update{val c=it.candidate;if(c?.product?.selectedVariant(id)!=null)it.copy(candidate=c.copy(variant=id))else it}}
    fun refreshCandidate(){
        val c=_state.value.candidate?:return
        if(c.code!=null&&c.option!=null)findSku(c.code,c.quantity,c.option,1,c.editingKey)
        else c.product?.let{readName(it.id,c.variant,c.quantity,c.editingKey)}
    }
    fun cancelCandidate(){if(_state.value.canEdit)_state.update{it.copy(candidate=null,error=null)}}
    fun addCandidate(){
        val s=_state.value
        val c=s.candidate?:return
        val reviewed=c.line?:return
        if(!s.canEdit)return
        val row=QuickDraftLine(reviewed,c.option?.supplierName?:c.product?.supplier?.companyName.orEmpty(),c.code,c.option,c.option?.lineTotal)
        val editing=c.editingKey
        if(s.rows.any{it.key==row.key&&it.key!=editing}||(editing==null&&s.rows.size>=50)){
            _state.update{it.copy(error="duplicate")};return
        }
        _state.update{it.copy(rows=if(editing!=null)it.rows.map{old->if(old.key==editing)row else old}else it.rows+row,
            candidate=null,skuLookup=null,names=emptyList(),query="",initialQty="",review=null,error=null,receipt=null)}
    }
    fun remove(key:String){if(_state.value.canEdit)_state.update{it.copy(rows=it.rows.filterNot{row->row.key==key},review=null)}}
    fun edit(row:QuickDraftLine){
        if(_state.value.rows.none{it.key==row.key})return
        if(row.code!=null&&row.option!=null)findSku(row.code,exactQuantityText(row.line.quantity),row.option,1,row.key)
        else readName(row.line.productId,row.line.variantId,exactQuantityText(row.line.quantity),row.key)
    }
    fun openReview(){val s=_state.value;if(s.ready)_state.update{it.copy(review=s.rows.map{row->row.line},receipt=null,error=null)}}
    fun cancelReview(){if(!_state.value.working)_state.update{it.copy(review=null)}}
    fun consumeLogin(){_state.update{it.copy(login=false)}}
    fun dismissReceipt(){_state.update{it.copy(receipt=null)}}

    fun submit(){
        val s=_state.value;val lines=s.review?:return
        if(!s.ready||s.rows.size!=lines.size||!s.rows.zip(lines).all{(r,l)->r.line.sameReview(l)})return
        if(SessionManager.token()==null){_state.update{it.copy(login=true)};return}
        val scope=pdpCartScope(s.origin)?:run{_state.update{it.copy(error="buyer_required")};return}
        file(scope,CompanionAttempt(UUID.randomUUID().toString(),lines.first().productId,lines,"quick-order"),false,false)
    }
    fun recover(){val s=_state.value;val a=s.pending?:return;val scope=pdpCartScope(s.origin)?:return;file(scope,a,true,true)}
    fun retry(){val s=_state.value;val a=s.pending?:return;val scope=pdpCartScope(s.origin)?:return;if(s.notFound)file(scope,a,true,false)}

    private fun file(scope:PdpCartScope,attempt:CompanionAttempt,existing:Boolean,recover:Boolean){
        if(_state.value.working||!pdpCartScopeCurrent(context,scope))return
        val keys=attempt.lines.map{it.productId+"::"+(it.variantId?:"null")}
        val acquired=mutableListOf<String>()
        for(key in keys){if(CartStore.serverAddInFlight.add(key))acquired.add(key)else{
            acquired.forEach{CartStore.serverAddInFlight.remove(it)};_state.update{it.copy(error="busy")};return}}
        _state.update{it.copy(working=true,notFound=false,error=null)}
        viewModelScope.launch{
            try{
                val a=if(existing)journal.stored(scope)else journal.reserve(scope,attempt)
                if(!pdpCartScopeCurrent(context,scope))return@launch
                if(a==null||a.key!=attempt.key){_state.update{it.copy(pending=a,error="recover")};return@launch}
                _state.update{it.copy(pending=a)}
                val r=ApiClient.retrofit(scope.base).create(NativePdpCartApi::class.java)
                    .submit(a.key,PdpCartRequest(a.lines,if(recover)true else null))
                if(!pdpCartScopeCurrent(context,scope))return@launch
                val response=r.body()
                val result=response?.takeIf{r.isSuccessful}?.checkedCompanionResults(a)
                if(result!=null){
                    val cleared=journal.clear(scope,a.key)
                    val current=try{ApiClient.cartApi(scope.base).getCart().body()?.takeIf{it.success}?.data?.suppliers
                        ?.flatMap{g->g.items.mapNotNull{it.toCartItemData(g.supplierName.orEmpty())}}}
                        catch(e:CancellationException){throw e}catch(_:Exception){null}
                    if(!pdpCartScopeCurrent(context,scope))return@launch
                    current?.filter{it.mergeKey in keys}?.forEach{CartStore.upsertServerLine(it,scope.storage)}
                    val accepted=result.filter{it.status!="rejected"}.map{it.productId+"::"+(it.variantId?:"null")}.toSet()
                    val rejected=result.filter{it.status=="rejected"}.associateBy{it.productId+"::"+(it.variantId?:"null")}
                    _state.update{it.copy(pending=if(cleared)null else a,receipt=a.lines.zip(result),review=null,historical=response?.replayed==true,
                        rows=it.rows.filterNot{row->row.key in accepted}.map{row->rejected[row.key]?.let{r->row.copy(needsReview=true,rejectedReason=r.reason)}?:row})}
                }else{
                    val error=parseErrorBody(r.errorBody())
                    val absent=recover&&r.code()==409&&error.code=="bulk_cart_filing_not_found"
                    _state.update{it.copy(notFound=absent,error=if(absent)"not_found_receipt"else "recover")}
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(pdpCartScopeCurrent(context,scope)){
                    var broken=false
                    val pending=try{journal.stored(scope)}catch(e:CancellationException){throw e}catch(_:Exception){broken=true;null}
                    val single=try{PdpCartJournal(context).stored(scope)}catch(e:CancellationException){throw e}catch(_:Exception){broken=true;null}
                    _state.update{it.copy(pending=pending,blockedProduct=single?.line?.productId,journalError=broken,error="recover")}
                }
            }finally{
                acquired.forEach{CartStore.serverAddInFlight.remove(it)}
                if(pdpCartScopeCurrent(context,scope))_state.update{it.copy(working=false)}
                else _state.value=QuickOrderState(loading=false,journalError=true,error="session_changed")
            }
        }
    }
}
