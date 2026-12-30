package com.zylod.wholesale.ui.screens

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.orderdetail.parseBuyerId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

internal data class RepeatDraft(val selected: Boolean, val quantity: String)
internal data class RepeatUi(val busy: Boolean = false, val error: String? = null,
    val original: RepeatPreview? = null, val review: RepeatPreview? = null,
    val draft: Map<String,RepeatDraft> = emptyMap(), val pending: RepeatRequest? = null,
    val receipt: RepeatReceipt? = null, val replayed: Boolean = false, val recoveryBlocked: Boolean = false) {
    fun selected(): List<RepeatItem>? {
        val checked=draft.filterValues { it.selected }
        val limit=original?.selectionLimit?.coerceIn(0,50) ?: return null
        if (checked.isEmpty() || checked.size > limit) return null
        return checked.map { (id,x) ->
            val q=parseWholesaleQuantity(x.quantity)?.takeIf { it<=10000.0 } ?: return null
            RepeatItem(id,q)
        }
    }
}

/** A reorder is a revision-bound cart write, never an order or charge. Preserve a
 * single confirmation durably before sending it, including across process death. */
internal class ReorderViewModel(private val app: Context, private val orderId: String, private val owner: String) : ViewModel() {
    private val stateFlow=MutableStateFlow(RepeatUi())
    val state=stateFlow.asStateFlow()
    private val prefs=app.getSharedPreferences("zylod_repeat_confirmations_v1",Context.MODE_PRIVATE)
    private var scopeKey: String?=null
    private var client: OrderDetailApi?=null
    private fun sameOwner() = owner.isNotBlank() && !SessionManager.token().isNullOrBlank() && parseBuyerId(SessionManager.userJson()) == owner
    private fun runWork(block: suspend () -> Unit) {
        if (stateFlow.value.busy) return
        if (!sameOwner()) { stateFlow.value=RepeatUi(error="Sign in to the account that owns this order.");return }
        stateFlow.update { it.copy(busy=true,error=null) }
        viewModelScope.launch {
            try { block() } catch (c: CancellationException) { throw c } catch (_: Exception) {
                if (sameOwner()) stateFlow.update { it.copy(error=if(it.pending!=null)
                    "Confirmation not verified. Retry this same confirmation; no new request is needed."
                    else "Could not load current terms. Check your connection and retry.") }
            } finally {
                if (sameOwner()) stateFlow.update { it.copy(busy=false) }
                else stateFlow.value=RepeatUi(error="The signed-in account changed. Open this order again.")
            }
        }
    }
    fun load() = runWork {
        val base=ServerConfig.resolve(app)
        val key=listOf(base.trimEnd('/'),owner,orderId).joinToString("|") { Uri.encode(it) }
        scopeKey=key;client=ApiClient.orderDetailApi(base)
        val raw=prefs.getString(key,null)
        if (raw!=null) {
            val op=runCatching { ApiClient.json.decodeFromString(RepeatRequest.serializer(),raw) }.getOrNull()
            if (op==null || op.action!="add" || op.reviewKey.isNullOrBlank() || op.operationKey.isNullOrBlank() || op.items.isEmpty()) {
                stateFlow.update { it.copy(recoveryBlocked=true,error="A previous cart confirmation could not be recovered. Check your cart before repeating this order.") }
                return@runWork
            }
            stateFlow.update { it.copy(pending=op) }
        }
        val r=client!!.repeatBasis(orderId);val view=r.body()?.takeIf { it.success }?.data
        if (!r.isSuccessful || view==null || view.orderId!=orderId || view.lines.distinctBy { it.orderItemId }.size!=view.lines.size) {
            stateFlow.update { it.copy(error=parseOrderDetailError(r.errorBody()?.string()) ?: "Original order terms are unavailable.") };return@runWork
        }
        val all=view.lines.size<=view.selectionLimit.coerceIn(0,50)
        stateFlow.update { it.copy(original=view,review=null,draft=view.lines.associate { line ->
            line.orderItemId to RepeatDraft(all,exactQuantityText(line.selectedQuantity))
        }) }
    }
    fun edit(id: String, selected: Boolean?=null, quantity: String?=null) {
        stateFlow.update { s ->
            val prev=s.draft[id]
            if (prev==null || s.busy || s.pending!=null || s.receipt!=null || s.recoveryBlocked) s
            else s.copy(draft=s.draft+(id to prev.copy(selected=selected?:prev.selected,quantity=quantity?:prev.quantity)),review=null,error=null)
        }
    }
    fun review() {
        val s=stateFlow.value;val items=s.selected() ?: return
        if (s.pending!=null || s.receipt!=null || s.recoveryBlocked) return
        runWork {
            stateFlow.update { it.copy(review=null) }
            val r=client!!.reviewRepeat(orderId,RepeatRequest("preview",items))
            val result=r.body()?.takeIf { it.success }?.data
            if (r.isSuccessful && result!=null && result.orderId==orderId &&
                result.lines.map { it.orderItemId }.sorted()==items.map { it.orderItemId }.sorted()) {
                stateFlow.update { it.copy(review=result) }
            } else stateFlow.update { it.copy(error=parseOrderDetailError(r.errorBody()?.string()) ?: "Could not verify this selection.") }
        }
    }
    fun confirm() {
        val s=stateFlow.value;val key=scopeKey ?: return
        if (s.receipt!=null || s.recoveryBlocked) return
        val op=s.pending ?: run {
            val selected=s.selected() ?: return
            val verified=s.review?.takeIf { it.matchesSelection(orderId,selected) } ?: return
            RepeatRequest("add",selected,verified.reviewKey,UUID.randomUUID().toString())
        }
        runWork {
            if (s.pending==null) {
                val saved=withContext(Dispatchers.IO) { prefs.edit().putString(key,ApiClient.json.encodeToString(RepeatRequest.serializer(),op)).commit() }
                if (!saved) { stateFlow.update { it.copy(error="Could not save the confirmation safely. Nothing was sent.") };return@runWork }
                stateFlow.update { it.copy(pending=op) }
            }
            if (!sameOwner()) return@runWork
            val r=client!!.confirmRepeat(orderId,op);val result=r.body()
            if (r.code()==400 || r.code()==409) {
                withContext(Dispatchers.IO) { prefs.edit().remove(key).commit() }
                stateFlow.update { it.copy(pending=null,review=null,error=parseOrderDetailError(r.errorBody()?.string()) ?: "Terms changed. Review your selection again.") }
            } else if (r.isSuccessful && result?.success==true && result.data?.confirms(orderId,op)==true) {
                withContext(Dispatchers.IO) { prefs.edit().remove(key).commit() }
                stateFlow.update { it.copy(pending=null,review=null,receipt=result.data,replayed=result.replayed) }
            } else stateFlow.update { it.copy(error="The server has not confirmed this addition. Retry the same confirmation.") }
        }
    }
}
