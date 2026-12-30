package com.zylod.wholesale.ui.cart

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.pdp.PdpCartScope
import com.zylod.wholesale.ui.pdp.pdpCartScope
import com.zylod.wholesale.ui.pdp.pdpCartScopeCurrent
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** The 039 cart is an owned, current server projection. Legacy unscoped
 * device rows are never automatically POSTed after login. No optimistic
 * edit/remove is promoted to a checkout-eligible cart without a fresh GET. */
class CartViewModel(private val appContext:Context):ViewModel(){
    val items:StateFlow<CartStore.State> = CartStore.state
    private val _authed=MutableStateFlow(SessionManager.token()!=null)
    val authed=_authed.asStateFlow()
    private val _itemErrors=MutableStateFlow<Map<String,String>>(emptyMap())
    val itemErrors=_itemErrors.asStateFlow()
    private val _notice=MutableStateFlow<String?>(null)
    val notice=_notice.asStateFlow()
    private val _syncing=MutableStateFlow(false)
    val syncing=_syncing.asStateFlow()
    private val _verified=MutableStateFlow(false)
    val verified=_verified.asStateFlow()
    private val _failure=MutableStateFlow<String?>(null)
    val failure=_failure.asStateFlow()
    private var scope:PdpCartScope?=null
    private var projectedScope:String?=null
    private val quantityJournal=CartQuantityJournal(appContext)
    private var quantityJournalBroken=false
    private val _quantityReview=MutableStateFlow<CartQuantityQuote?>(null)
    val quantityReview=_quantityReview.asStateFlow()
    private val _quantityPending=MutableStateFlow<CartQuantityAttempt?>(null)
    val quantityPending=_quantityPending.asStateFlow()
    private val _quantityNotFound=MutableStateFlow(false)
    val quantityNotFound=_quantityNotFound.asStateFlow()
    private val _quantityError=MutableStateFlow<String?>(null)
    val quantityError=_quantityError.asStateFlow()
    private val _quantityReceipt=MutableStateFlow<CartQuantityQuote?>(null)
    val quantityReceipt=_quantityReceipt.asStateFlow()
    private val saveJournal=CartSaveJournal(appContext)
    private val _saveReview=MutableStateFlow<CartSavePreview?>(null)
    val saveReview=_saveReview.asStateFlow()
    private val _savePending=MutableStateFlow<CartSavePreview?>(null)
    val savePending=_savePending.asStateFlow()
    private val _saveError=MutableStateFlow<String?>(null)
    val saveError=_saveError.asStateFlow()
    private val _saveReceipt=MutableStateFlow<CartSaveReceipt?>(null)
    val saveReceipt=_saveReceipt.asStateFlow()
    private var saveJournalBroken=false

    init{
        viewModelScope.launch{
            SessionManager.expiredTick.collect{
                val tokenNow=SessionManager.token()!=null
                if(!tokenNow){_notice.value="session_ended";scope=null;_verified.value=false}
                _authed.value=tokenNow
            }
        }
    }
    fun consumeNotice(){_notice.value=null}
    fun clearItemError(itemId:String){_itemErrors.update{it-itemId}}
    fun sameActiveBuyer()=scope?.let{pdpCartScopeCurrent(appContext,it)}==true
    fun hasVisibleCart()=sameActiveBuyer()&&scope?.storage==projectedScope
    fun currentForActiveBuyer()=hasVisibleCart()&&_verified.value&&_savePending.value==null&&!saveJournalBroken&&
        _quantityPending.value==null&&!quantityJournalBroken

    fun refresh(){
        if(_syncing.value)return
        _verified.value=false;_failure.value=null;_saveReview.value=null;_savePending.value=null;_saveReceipt.value=null;_saveError.value=null;saveJournalBroken=false
        _quantityReview.value=null;_quantityPending.value=null;_quantityNotFound.value=false;_quantityError.value=null;_quantityReceipt.value=null;quantityJournalBroken=false
        _authed.value=SessionManager.token()!=null
        if(!_authed.value){scope=null;return}
        _syncing.value=true
        viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(appContext)
                val active=pdpCartScope(base)
                if(active==null){scope=null;_failure.value="buyer_required";return@launch}
                scope=active
                _savePending.value=try{saveJournal.stored(active)}catch(e:CancellationException){throw e}catch(_:Exception){saveJournalBroken=true;_saveError.value="save_journal_failed";null}
                _quantityPending.value=try{quantityJournal.stored(active)}catch(e:CancellationException){throw e}catch(_:Exception){quantityJournalBroken=true;_quantityError.value="quantity_journal_failed";null}
                val rows=readAndProject(active)
                if(rows==null&&pdpCartScopeCurrent(appContext,active))_failure.value="read_failed"
            }catch(e:CancellationException){throw e}catch(_:Exception){_failure.value="read_failed"}
            finally{_syncing.value=false}
        }
    }

    private suspend fun readAndProject(active:PdpCartScope):List<CartItemData>?{
        if(!pdpCartScopeCurrent(appContext,active))return null
        val response=try{ApiClient.cartApi(active.base).getCart()}catch(e:CancellationException){throw e}catch(_:Exception){return null}
        if(!pdpCartScopeCurrent(appContext,active))return null
        if(response.code()==401){_authed.value=false;_verified.value=false;return null}
        val actual=response.body()?.takeIf{response.isSuccessful&&it.success}?.data?.reviewableCartRows()?:return null
        // Replace with the server's rows only; never import unknown legacy
        // local drafts. Existing account entry requires explicit reviewed adds.
        CartStore.replaceItems(actual,active.storage)
        if(!pdpCartScopeCurrent(appContext,active))return null
        projectedScope=active.storage
        _authed.value=true;_verified.value=true;_failure.value=null
        return actual
    }

    fun stepFor(item:CartItemData):Double =
        if(item.purchaseUnit.equals("kg",ignoreCase=true)||
            listOfNotNull(item.quantity,item.moq,item.stockQuantity,item.maxOrderQty).any{it.isFinite()&&it%1.0!=0.0})0.01
        else maxOf(1.0,Math.round(item.moq/5.0).toDouble())

    fun changeQuantity(item:CartItemData,delta:Int){
        val cap=wholesaleQuantityCap(item.stockQuantity,item.maxOrderQty)
        setQuantityInput(item,adjustedWholesaleQuantity(exactQuantityText(item.quantity),item.moq,cap,stepFor(item),delta))
    }

    fun setQuantityInput(item:CartItemData,raw:String){
        if(!item.purchaseBasisAvailable||!item.variantIdentityAvailable||item.pricingIssue!=null){
            _itemErrors.update{it+(item.id to "review_changed")};return
        }
        val issue=wholesaleQuantityIssue(raw,item.moq,item.stockQuantity,item.maxOrderQty)
        if(issue!=null){_itemErrors.update{it+(item.id to issue)};return}
        val quantity=parseWholesaleQuantity(raw)?:return
        if(quantity==item.quantity){clearItemError(item.id);return}
        previewQuantity(item,quantity)
    }

    fun removeItem(item:CartItemData){mutateRemove(item)}

    /** A fresh owned read must match the displayed row before any mutation.
     * After dispatch, exactly one fresh GET reconciles outcome, even if the
     * acknowledgement was lost. No auto-retry, no optimistic totals. */
    private fun mutateRemove(review:CartItemData){
        val active=scope?:return
        if(_syncing.value||!currentForActiveBuyer()||!CartStore.isServerItem(review))return
        _syncing.value=true;_verified.value=false;_failure.value=null;clearItemError(review.id)
        viewModelScope.launch{
            try{
                val fresh=readAndProject(active)
                if(fresh==null){_failure.value="read_failed";return@launch}
                val before=fresh.firstOrNull{it.id==review.id}
                if(before==null||!before.sameReviewedCartRow(review)){
                    _itemErrors.update{it+(review.id to "review_changed")}
                    _notice.value="review_changed"
                    return@launch
                }
                _verified.value=false
                var acknowledged=false
                var failure:String?=null
                try{
                    if(!pdpCartScopeCurrent(appContext,active))return@launch
                    val r=ApiClient.cartApi(active.base).deleteItem(review.id)
                    acknowledged=r.isSuccessful&&r.body()?.success==true
                    if(!acknowledged&&r.code()!=404)failure=parseErrorBody(r.errorBody()).error
                }catch(e:CancellationException){throw e}catch(_:Exception){failure=null}
                if(!pdpCartScopeCurrent(appContext,active))return@launch
                val reconciled=readAndProject(active)
                if(reconciled==null){
                    _verified.value=false;_failure.value="outcome_unknown";return@launch
                }
                val after=reconciled.firstOrNull{it.id==review.id}
                if(after==null){
                    _notice.value="removed_verified"
                }else{
                    _itemErrors.update{it+(review.id to (failure?:if(acknowledged)"review_changed" else "outcome_changed"))}
                    _notice.value="outcome_changed"
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){_verified.value=false;_failure.value="outcome_unknown"}
            finally{
                if(!pdpCartScopeCurrent(appContext,active)){_verified.value=false;scope=null}
                _syncing.value=false
            }
        }
    }

    fun clearQuantityReview(){if(!_syncing.value){_quantityReview.value=null;_quantityError.value=null}}
    fun clearQuantityReceipt(){_quantityReceipt.value=null}

    private fun previewQuantity(row:CartItemData,target:Double){
        val active=scope?:return
        if(_syncing.value||!currentForActiveBuyer())return
        if(row.reviewedLineRevision?.matches(Regex("cart1:[0-9a-f]{64}"))!=true){
            _quantityError.value="quantity_unavailable";return
        }
        _syncing.value=true;_quantityReview.value=null;_quantityError.value=null;_quantityReceipt.value=null
        viewModelScope.launch{
            try{
                val response=ApiClient.retrofit(active.base).create(NativeCartQuantityApi::class.java)
                    .quote(row.id,exactQuantityText(target))
                if(!pdpCartScopeCurrent(appContext,active))return@launch
                val quote=response.body()?.takeIf{response.isSuccessful&&it.success}?.data
                if(quote==null||!quote.matchesCartReview(row,target)){
                    _quantityError.value="review_changed";_verified.value=false
                    if(readAndProject(active)==null)_failure.value="read_failed"
                    return@launch
                }
                _quantityReview.value=quote
            }catch(e:CancellationException){throw e}catch(_:Exception){_quantityError.value="quantity_preview_failed"}
            finally{_syncing.value=false}
        }
    }

    fun confirmQuantity(){
        val quote=_quantityReview.value?:return
        if(!currentForActiveBuyer())return
        val row=CartStore.state.value.items.singleOrNull{it.id==quote.cartItemId}
        if(row==null||!quote.matchesCartReview(row,quote.quantity)){_quantityReview.value=null;_quantityError.value="review_changed";return}
        fileQuantity(CartQuantityAttempt(java.util.UUID.randomUUID().toString(),quote),existing=false,recover=false)
    }
    fun recoverQuantity(){_quantityPending.value?.let{fileQuantity(it,existing=true,recover=true)}}
    fun retryQuantity(){if(_quantityNotFound.value)_quantityPending.value?.let{fileQuantity(it,existing=true,recover=false)}}

    private fun fileQuantity(attempt:CartQuantityAttempt,existing:Boolean,recover:Boolean){
        val active=scope?:return
        if(_syncing.value||!sameActiveBuyer()||(!existing&&!currentForActiveBuyer()))return
        _syncing.value=true;_verified.value=false;_quantityError.value=null;_quantityNotFound.value=false
        viewModelScope.launch{
            try{
                val pending=if(existing)quantityJournal.stored(active)else quantityJournal.reserve(active,attempt)
                if(!pdpCartScopeCurrent(appContext,active))return@launch
                if(pending==null||pending.key!=attempt.key){_quantityPending.value=pending;_quantityError.value="quantity_recover";return@launch}
                _quantityPending.value=pending
                val response=ApiClient.retrofit(active.base).create(NativeCartQuantityApi::class.java)
                    .file(pending.quote.cartItemId,pending.key,pending.request(recover))
                if(!pdpCartScopeCurrent(appContext,active))return@launch
                val receipt=response.body()?.takeIf{response.isSuccessful}?.checkedReceipt(pending)
                if(receipt!=null){
                    if(quantityJournal.clear(active,pending.key))_quantityPending.value=null
                    _quantityReview.value=null;_quantityReceipt.value=receipt
                    if(readAndProject(active)==null)_failure.value="read_failed"
                    _notice.value="quantity_receipt_verified"
                }else{
                    val error=parseErrorBody(response.errorBody())
                    when{
                        recover&&response.code()==409&&error.code=="filing_not_found"->{
                            _quantityNotFound.value=true;_quantityError.value="quantity_not_found"
                        }
                        !recover&&response.code()==409&&error.code in setOf("cart_line_changed","insufficient_stock")->{
                            if(quantityJournal.clear(active,pending.key))_quantityPending.value=null
                            _quantityReview.value=null;_quantityError.value="review_changed"
                            if(readAndProject(active)==null)_failure.value="read_failed"
                        }
                        else->_quantityError.value="quantity_recover"
                    }
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(pdpCartScopeCurrent(appContext,active)){
                    _quantityPending.value=try{quantityJournal.stored(active)}catch(e:CancellationException){throw e}catch(_:Exception){quantityJournalBroken=true;null}
                    _quantityError.value=if(_quantityPending.value!=null)"quantity_recover" else "quantity_journal_failed"
                }
            }finally{
                if(!pdpCartScopeCurrent(appContext,active)){
                    _verified.value=false;scope=null;_quantityPending.value=null;_quantityReview.value=null;_quantityReceipt.value=null
                }
                _syncing.value=false
            }
        }
    }

    fun clearSaveReview(){if(!_syncing.value){_saveReview.value=null;_saveReceipt.value=null;_saveError.value=null}}

    fun previewSave(item:CartItemData){
        val active=scope?:return
        if(_syncing.value||!currentForActiveBuyer())return
        _syncing.value=true;_saveReview.value=null;_saveError.value=null;_saveReceipt.value=null
        viewModelScope.launch{
            try{
                val response=ApiClient.retrofit(active.base).create(NativeCartSaveApi::class.java)
                    .transfer(item.id,CartSaveRequest("preview"))
                if(!pdpCartScopeCurrent(appContext,active))return@launch
                val body=response.body()?.takeIf{response.isSuccessful&&it.success}?.data
                val review=body?.let{runCatching{ApiClient.json.decodeFromJsonElement(CartSavePreview.serializer(),it)}.getOrNull()}
                if(review==null||!review.matchesCartLine(item)){_saveError.value="save_review_changed";return@launch}
                _saveReview.value=review
            }catch(e:CancellationException){throw e}catch(_:Exception){_saveError.value="save_preview_failed"}
            finally{_syncing.value=false}
        }
    }

    fun confirmSave(){val review=_saveReview.value?:return;if(review.canConfirm())performSave(review,false)}
    fun retrySave(){val review=_savePending.value?:return;if(review.canConfirm())performSave(review,true)}

    private fun performSave(review:CartSavePreview,existing:Boolean){
        val active=scope?:return
        if(_syncing.value||!sameActiveBuyer()||(!existing&&!currentForActiveBuyer()))return
        _syncing.value=true;_verified.value=false;_saveError.value=null
        viewModelScope.launch{
            try{
                val pending=if(existing)saveJournal.stored(active)else saveJournal.reserve(active,review)
                if(!pdpCartScopeCurrent(appContext,active))return@launch
                if(pending==null||pending.reviewKey!=review.reviewKey){_savePending.value=pending;_saveError.value="save_recover";return@launch}
                _savePending.value=pending
                val response=ApiClient.retrofit(active.base).create(NativeCartSaveApi::class.java)
                    .transfer(pending.cartItemId,CartSaveRequest("confirm",pending.reviewKey))
                if(!pdpCartScopeCurrent(appContext,active))return@launch
                val body=response.body()?.takeIf{response.isSuccessful&&it.success&&it.replayed!=null}
                val receipt=body?.data?.let{runCatching{ApiClient.json.decodeFromJsonElement(CartSaveReceipt.serializer(),it)}.getOrNull()}
                if(receipt!=null&&receipt.matchesReview(pending)){
                    if(saveJournal.clear(active,receipt.reviewKey))_savePending.value=null
                    _saveReceipt.value=receipt;_saveReview.value=null
                    if(readAndProject(active)==null)_failure.value="read_failed"
                }else{
                    // A definite 409 changed review is a non-mutation on the
                    // server contract. If the key was already used with a
                    // different review, do not claim success.
                    val error=parseErrorBody(response.errorBody())
                    if(response.code()==409&&error.code=="CART_SAVE_REVIEW_CHANGED"&&pending.reviewKey!=null){
                        if(saveJournal.clear(active,pending.reviewKey))_savePending.value=null
                        _saveReview.value=null;_saveError.value="save_review_changed"
                        if(readAndProject(active)==null)_failure.value="read_failed"
                    }else _saveError.value="save_recover"
                }
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(pdpCartScopeCurrent(appContext,active)){
                    _savePending.value=try{saveJournal.stored(active)}catch(e:CancellationException){throw e}catch(_:Exception){saveJournalBroken=true;null}
                    _saveError.value=if(_savePending.value!=null)"save_recover" else "save_journal_failed"
                }
            }finally{
                if(!pdpCartScopeCurrent(appContext,active)){_verified.value=false;scope=null;_savePending.value=null;_saveReview.value=null;_saveReceipt.value=null}
                _syncing.value=false
            }
        }
    }

}
