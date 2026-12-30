package com.zylod.wholesale.ui.finance

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.paychoice.pinnedPaymentWire
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

data class PaymentMethodDetailUiState(
    /** Resolving / fetching the list (skeleton while empty). */
    val loading: Boolean = true,
    /** The pinned id from the entry query (empty → default/first row). */
    val requestedId: String = "",
    val row: PaymentMethodRowDto? = null,
    /** A pinned id that the successful list does not contain. */
    val notFound: Boolean = false,
    /** Load failure text (with Retry) — null on success. */
    val error: String? = null,
    /** Signed out (no token, or a 401 after the refresh attempt) — the gate. */
    val needsAuth: Boolean = false,
    /** The visible row came from the saved disk cache (loaded offline). */
    val offlineFromCache: Boolean = false,
    /** Delete in flight — the Remove button is disabled. */
    val deleting: Boolean = false,
    /** Real DELETE success → the screen pops back to the list. */
    val deleted: Boolean = false,
    /** A failed delete — surfaced as a snackbar, non-fatal. */
    val actionError: String? = null,
)

class PaymentMethodsDetailViewModel(private val appContext:Context,val pageId:String):ViewModel(){
 private val _state=MutableStateFlow(PaymentMethodDetailUiState());val state=_state.asStateFlow()
 private var job:Job?=null;private var gen=0;private var token:String?=null;private var query="";private var api:FinanceApi?=null;private var owner:String?=null
 private fun active(g:Int)=gen==g && token!=null && SessionManager.token()==token
 fun load(entryQuery:String?=null){
  if(entryQuery!=null)query=entryQuery
  val g=++gen;job?.cancel();val t=SessionManager.token();token=t;api=null;owner=null
  if(t==null){_state.value=PaymentMethodDetailUiState(loading=false,needsAuth=true);return}
  val id=paymentMethodIdFromQuery(query).orEmpty()
  // An invalid named selection must not silently fall back to a different default.
  if(query.isNotBlank() && (id.isBlank()||id.length>128||id.any{it.isWhitespace()||it.isISOControl()||it in "/?#&="}||
    query.removePrefix("?").split('&').count{it.substringBefore('=')=="id"}>1)){
   _state.value=PaymentMethodDetailUiState(loading=false,notFound=true);return}
  _state.value=PaymentMethodDetailUiState(requestedId=id)
  job=viewModelScope.launch{
   try{
    val http=pinnedPaymentWire(ServerConfig.resolve(appContext),t)
    val profile=http.create(ProfileApi::class.java).me()
    if(!active(g))return@launch
    if(profile.code()==401){_state.value=PaymentMethodDetailUiState(loading=false,needsAuth=true);return@launch}
    val me=profile.body()?.takeIf{profile.isSuccessful&&it.success}?.data?:error("profile")
    val service=http.create(FinanceApi::class.java);val r=service.paymentMethods()
    if(!active(g))return@launch
    if(r.code()==401){_state.value=PaymentMethodDetailUiState(loading=false,needsAuth=true);return@launch}
    val rows=r.body()?.takeIf{r.isSuccessful&&it.success}?.data?:error("records")
    check(me.id.isNotBlank()&&rows.none{it.userId!=me.id||it.id.isNullOrBlank()}&&rows.map{it.id}.distinct().size==rows.size)
    val chosen=if(id.isNotBlank())rows.singleOrNull{it.id==id}else rows.firstOrNull{it.isDefault}?:rows.firstOrNull()
    // The legacy API returns full stored mobile/bank account strings; the private
    // screen only needs the last four, never persists the list, and keeps no offline fallback.
    val redacted=chosen?.copy(accountNumber=chosen.accountNumber?.takeLast(4)?.takeIf{it.matches(Regex("[0-9]{4}"))})
    owner=me.id;api=service;_state.value=PaymentMethodDetailUiState(loading=false,requestedId=id,row=redacted,notFound=id.isNotBlank()&&chosen==null)
   }catch(e:CancellationException){throw e}catch(_:Exception){if(gen==g)_state.value=if(active(g))PaymentMethodDetailUiState(loading=false,requestedId=id,error="বর্তমান রেকর্ড পড়া যায়নি।")else PaymentMethodDetailUiState(loading=false,needsAuth=true)}
  }
 }
 fun retry(){load()}
 fun consumeActionError(){_state.update{it.copy(actionError=null)}}
 fun delete(){
  val s=_state.value;val id=s.row?.id?:return;val service=api?:return;val g=gen
  if(!active(g)||s.row.userId!=owner||s.deleting||s.deleted||s.loading)return
  _state.value=s.copy(deleting=true,actionError=null)
  job=viewModelScope.launch{try{
   val r=service.deletePaymentMethod(id);if(!active(g))return@launch
   if(r.isSuccessful&&r.body()?.success==true)_state.value=PaymentMethodDetailUiState(loading=false,deleted=true)
   else _state.value=s.copy(deleting=false,actionError="সরানোর ফল নিশ্চিত হয়নি। আবার পাঠানোর আগে বর্তমান রেকর্ড পড়ুন।",row=null,error="বর্তমান রেকর্ড আবার পড়ুন।")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(active(g))_state.value=PaymentMethodDetailUiState(loading=false,requestedId=id,error="রেকর্ড সরানোর ফল জানা যায়নি। আবার বর্তমান তালিকা পড়ুন।")}}
 }
}
fun paymentMethodIdFromQuery(query: String?): String? {
    val raw = query?.trim().orEmpty()
    if (raw.isEmpty()) return null
    val named = Regex("(?:^|&)id=([^&]+)").find(raw)?.groupValues?.get(1)
    if (!named.isNullOrBlank()) return named
    return raw.takeIf { !it.contains('=') }
}
