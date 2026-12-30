package com.zylod.wholesale.ui.wishlist

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.orderdetail.parseBuyerId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

internal data class SavedMoveState(val visible:Boolean=false,val row:SaveForLaterRowDto?=null,val typed:String="",val review:SavedMoveReview?=null,
    val pending:SavedMoveReview?=null,val receipt:SavedMoveReceipt?=null,val replayed:Boolean=false,val loading:Boolean=false,
    val sending:Boolean=false,val error:String?=null)

internal class SavedMoveReviewViewModel(private val app:Context):ViewModel(){
    private val _state=MutableStateFlow(SavedMoveState())
    val state:StateFlow<SavedMoveState> = _state.asStateFlow()
    private var read:Job?=null
    private var sequence=0L
    private data class Scope(val owner:String,val origin:String,val token:String)
    private fun scope():Scope? {
        val owner=parseBuyerId(SessionManager.userJson())?.takeIf(String::isNotBlank) ?: return null
        val origin=ServerConfig.cached(app)?.trimEnd('/')?.takeIf(String::isNotBlank) ?: return null
        return Scope(owner,origin,SessionManager.token() ?: return null)
    }
    private val prefs get()=app.getSharedPreferences("native_saved_move_v1",Context.MODE_PRIVATE)
    private fun key(s:Scope)=s.origin.length.toString()+":"+s.origin+s.owner
    private fun pending(s:Scope):SavedMoveReview?=prefs.getString(key(s),null)?.let {ApiClient.json.decodeFromString(SavedMoveReview.serializer(),it)}
    private fun put(s:Scope,v:SavedMoveReview?)=if(v==null) prefs.edit().remove(key(s)).commit() else
        prefs.edit().putString(key(s),ApiClient.json.encodeToString(SavedMoveReview.serializer(),v)).commit()
    fun resume(){
        val who=scope() ?: run {_state.value=SavedMoveState();return}
        val p=runCatching{pending(who)}
        if(p.isFailure) _state.value=SavedMoveState(visible=true,error="Cannot verify a previously saved move. Check your cart before starting another.")
        else if(p.getOrNull()!=null) _state.value=SavedMoveState(visible=true,pending=p.getOrNull())
    }
    fun open(row:SaveForLaterRowDto){
        if(_state.value.sending) return
        val who=scope() ?: return
        val p=runCatching {pending(who)}
        if(p.isFailure || p.getOrNull()!=null){resume();return}
        if(row.userId!=who.owner || row.id.isNullOrBlank() || row.productId.isNullOrBlank()) return
        _state.value=SavedMoveState(visible=true,row=row);review()
    }
    fun edit(raw:String){
        if(_state.value.sending || _state.value.pending!=null)return
        ++sequence;read?.cancel()
        _state.update {it.copy(typed=raw,review=null,receipt=null,loading=false,error=null)}
    }
    fun dismiss(){
        if(_state.value.sending)return
        ++sequence;read?.cancel()
        _state.value=SavedMoveState(pending=_state.value.pending)
    }
    fun forgetAfterCartCheck(){
        val st=_state.value;val p=st.pending ?: return;val who=scope() ?: return
        if(st.sending)return
        viewModelScope.launch{gate.withLock{if(scope()==who && pending(who)==p && put(who,null))_state.value=SavedMoveState()}}
    }
    fun review(){
        val st=_state.value;val row=st.row?:return;val who=scope()?:return
        if(st.sending || st.pending!=null || row.userId!=who.owner) return
        val raw=st.typed.trim();val qty=if(raw.isEmpty()) null else savedMoveQuantity(raw)
        if(raw.isNotEmpty() && qty==null){_state.update {it.copy(error="Enter a positive quantity in hundredths; no amount was changed.",review=null)};return}
        val i=++sequence;read?.cancel()
        _state.update {it.copy(loading=true,review=null,error=null,receipt=null)}
        read=viewModelScope.launch{
            try{
                val r=ApiClient.saveForLaterApi(who.origin).reviewMove(row.id!!,SavedMoveBody("preview",quantity=qty))
                if(i!=sequence) return@launch
                if(scope()!=who){_state.value=SavedMoveState(visible=true,error="Account changed. Reopen saved items.");return@launch}
                val v=r.body()?.takeIf{r.isSuccessful && it.success}?.data?.takeIf{it.matches(row,qty)}
                if(v==null){_state.update{it.copy(loading=false,error="Cannot verify this saved item and quantity. Refresh the list; no move was requested.")};return@launch}
                _state.update{it.copy(loading=false,review=v,error=if(v.ready&&!v.authorizable()) "The reviewed terms are incomplete. Nothing was moved." else null)}
            }catch(c:CancellationException){throw c}catch(_:Exception){if(i==sequence)_state.update{it.copy(loading=false,error="Could not review the current cart terms. No move was requested.")}}
        }
    }
    /** Send only an explicit reviewed move, or an explicit same-key recovery.
     * Persist its exact server facts before the request so losing the answer
     * cannot result in POST /cart + DELETE or an automatically enlarged order. */
    fun confirm(){
        val st=_state.value;val rev=st.pending ?: st.review ?: return
        val who=scope() ?: return
        if(st.sending || !rev.authorizable() || st.pending==null && st.row?.userId!=who.owner)return
        _state.update{it.copy(sending=true,error=null)}
        viewModelScope.launch {
            try {
                val claimed=gate.withLock {
                    if(scope()!=who) false else {
                        val existing=pending(who)
                        if(existing==null) {
                            if(st.pending!=null) false else put(who,rev)
                        } else existing==rev
                    }
                }
                if(!claimed){_state.value=SavedMoveState(visible=true,error="A different move is awaiting reconciliation. Check the cart and reopen saved items.");return@launch}
                _state.update {it.copy(pending=rev)}
                if(scope()!=who){_state.value=SavedMoveState(visible=true,error="Account changed. Reopen saved items.");return@launch}
                val v=ApiClient.saveForLaterApi(who.origin).confirmMove(rev.savedItemId!!,
                    SavedMoveBody("confirm",quantity=moveDecimal(rev.requestedQuantity),reviewKey=rev.reviewKey))
                if(scope()!=who){_state.value=SavedMoveState(visible=true,error="Account changed. Reopen saved items.");return@launch}
                if(v.code()==409) {
                    val raw=v.errorBody()?.string()
                    val code=runCatching {kotlinx.serialization.json.Json.parseToJsonElement(raw.orEmpty()) as kotlinx.serialization.json.JsonObject}.getOrNull()?.get("code")?.toString()?.trim('"')
                    if(code=="SAVED_REVIEW_CHANGED"){
                        gate.withLock{if(pending(who)==rev)put(who,null)}
                        _state.update{it.copy(sending=false,pending=null,review=null,error="The saved item or cart terms changed. Review again before deciding.")};return@launch
                    }
                }
                val envelope=v.body()?.takeIf{v.isSuccessful && it.success}
                val receipt=envelope?.data?.takeIf{it.verifies(rev)}
                if(receipt==null){_state.update{it.copy(sending=false,pending=rev,error="Move not confirmed. Check the cart or retry the same reviewed move.")};return@launch}
                gate.withLock{if(pending(who)==rev)put(who,null)}
                _state.value=SavedMoveState(visible=true,receipt=receipt,replayed=envelope.replayed)
            }catch(c:CancellationException){throw c}catch(_:Exception){
                _state.update{it.copy(sending=false,pending=if(scope()==who) it.pending else null,error="Could not confirm the move. Check the cart before retrying.")}
            }
        }
    }
    private companion object { val gate=Mutex() }
}
