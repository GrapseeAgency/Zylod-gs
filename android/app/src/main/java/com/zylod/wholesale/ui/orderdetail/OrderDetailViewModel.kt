package com.zylod.wholesale.ui.orderdetail

import android.content.Context
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.OrderDetailApi
import com.zylod.wholesale.data.api.ProfileApi
import com.zylod.wholesale.data.api.ProfileMeDto
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import com.zylod.wholesale.data.api.OrderDetailOrder
import com.zylod.wholesale.data.api.OrderDetailPaymentSubmitPayload
import com.zylod.wholesale.data.api.OrderDetailReceipt
import com.zylod.wholesale.data.api.OrderDetailCancelPayload
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.parseOrderDetailError
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.logistics.orderIdFromQuery
import com.zylod.wholesale.ui.wallet.formatBdt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * t274 — BUYER ORDER-DETAIL VM (pageId "order-detail"): the honest Kotlin
 * port of order-detail-page.tsx against the verified server contracts
 * (data/api/OrderDetailApi.kt).
 *
 *  - ORDER RESOLUTION (web parity): the entry query pins the order via
 *    [orderIdFromQuery] ("orderId=x", an "id=x" pair, or a bare token).
 *    NO id → the honest "No order selected" state with a jump to My Orders
 *    — never a fabricated fallback id.
 *  - AUTH: no token → no call at all, the honest needsAuth gate. A 401 on
 *    the fetch means a real end of session (the shared OkHttp authenticator
 *    has already attempted one token refresh by then) → needsAuth. 404 is a
 *    DEFINITIVE answer ("Order not found") — the honest card. 403 answers
 *    the error ladder like the web's generic failure text.
 *  - MONEY DERIVATIONS (ported verbatim): verifiedPaid = Σ success payments;
 *    remainingDue = max(0, total − verifiedPaid); canSubmitPayment = owner
 *    && paymentStatus unpaid|partial; canCancelOrder mirrors the API guards
 *    (pre-verification AND every shipment still pending|confirmed);
 *    subtotal/shipping = Σ per shipment; estDelivery = the earliest
 *    supplier-set date; the 4-step stepper reads REAL statuses only.
 *  - CANCEL (Task 57-a/58): whole-order when subOrderIds is null, scoped to
 *    one shipment otherwise; success reloads (the honest counts land in the
 *    notice banner exactly as the web toast renders them).
 *  - Proof is evidence of an already-made payment. Always send the buyer's
 *    exact entered amount and reconcile the recorded row on the owned order.
 *    Never initiate a payment merely because the buyer opened a form.
 */
internal fun exactBuyerOrderRead(profile:ProfileMeDto?,requestedId:String,order:OrderDetailOrder?):OrderDetailOrder? =
    order?.takeIf{profile!=null&&profile.userType=="buyer"&&profile.accountStatus=="active"&&profile.id.isNotBlank()&&
        requestedId.isNotBlank()&&it.id==requestedId&&it.buyerId==profile.id}

internal fun canonicalOrderDetailStatus(input:List<String?>):String {
    val states=input.map{it?.lowercase(Locale.ROOT) ?: "pending"}
    if(states.isEmpty())return "pending"
    for(final in listOf("delivered","cancelled","returned")) if(states.all{it==final})return final
    if(states.any{it in listOf("cancelled","returned","delivered")})return "partial"
    if(states.any{it=="shipped"})return "shipped"
    if(states.all{it=="packed"})return "packed"
    if(states.any{it in listOf("confirmed","packed")})return "confirmed"
    return "pending"
}

data class OrderDetailUiState(
    /** Resolving / fetching the order (skeleton while empty). */
    val loading: Boolean = true,
    /** False → the entry query carried no order id (the "No order selected" state). */
    val hasOrderId: Boolean = false,
    /** The resolved order id (empty until the query yields one). */
    val orderId: String = "",
    val order: OrderDetailOrder? = null,
    /** Load failure text (with Retry) — empty on success. */
    val error: String = "",
    /** Definitive HTTP 404 → the honest "Order not found" card. */
    val notFound: Boolean = false,
    /** Signed out (no token, or a 401 after the refresh attempt) — the gate. */
    val needsAuth: Boolean = false,

    /* ── cancel (Task 57-a/58) ── */
    /** Confirm dialog visibility; label distinguishes whole-order vs shipment. */
    val cancelDialogOpen: Boolean = false,
    /** Non-null → the confirm targets ONE shipment (id + display label). */
    val cancelShipmentId: String? = null,
    val cancelShipmentLabel: String = "",
    val cancelling: Boolean = false,
    /** Dialog-local failure line — the verbatim server guard message. */
    val cancelError: String = "",
    /** Success feedback line (the honest server counts) — surfaced as a banner. */
    val cancelNotice: String = "",

    /* ── submit payment (Task 56-b) ── */
    val payDialogOpen: Boolean = false,
    /** Index into the shared PAYMENT_METHOD_OPTIONS table. */
    val payMethodIdx: Int = 0,
    val payTrxId: String = "",
    val payAmount: String = "",
    val paySender: String = "",
    val payNote: String = "",
    val paySubmitting: Boolean = false,
    val payError: String = "",
    /** Success feedback line — surfaced as a banner (sonner parity). */
    val payNotice: String = "",

    /* ── receipt (Task 128-c) ── */
    val receiptOpen: Boolean = false,
    val receiptLoading: Boolean = false,
    val receiptError: String = "",
    val receipt: OrderDetailReceipt? = null,
)

class OrderDetailViewModel(
    private val appContext: Context,
) : ViewModel() {

    private val _state = MutableStateFlow(OrderDetailUiState())
    val state: StateFlow<OrderDetailUiState> = _state.asStateFlow()

    private var baseUrl: String? = null
    private var loadJob: Job? = null
    private var lastQuery: String = ""
    private var readToken: String? = null
    private var readBuyer: String? = null
    private var readOrigin: String? = null
    private var readGeneration = 0
    private var receiptJob: Job? = null

    private fun scopedApi(base:String,token:String):Retrofit {
        val client=OkHttpClient.Builder().addInterceptor{chain->chain.proceed(chain.request().newBuilder().header("Authorization","Bearer "+token).build())}.build()
        return Retrofit.Builder().baseUrl(base.trimEnd('/')+"/").client(client).addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
    }
    fun readOwnerCurrent():Boolean {
        val order=_state.value.order?:return false
        val token=readToken?:return false
        val buyer=readBuyer?:return false
        val base=readOrigin?:return false
        val cachedBuyer=parseBuyerId(SessionManager.userJson())
        return SessionManager.token()==token && (cachedBuyer==null||cachedBuyer==buyer) &&
            ServerConfig.cached(appContext)?.trimEnd('/')==base && order.id==_state.value.orderId && order.buyerId==buyer
    }
    private fun clearRead(keepId:Boolean=true) {
        readGeneration++;loadJob?.cancel();receiptJob?.cancel();readToken=null;readBuyer=null;readOrigin=null;baseUrl=null
        val id=_state.value.orderId.takeIf{keepId}.orEmpty()
        _state.value=OrderDetailUiState(loading=false,hasOrderId=id.isNotBlank(),orderId=id,needsAuth=id.isNotBlank())
    }
    fun checkReadOwner() {
        if(_state.value.order!=null&&!readOwnerCurrent()){clearRead();return}
        if(readToken!=null&&SessionManager.token()!=readToken)clearRead()
    }

    init {
        // 401→refresh→logout chain: a dropped session moves the screen to
        // the sign-in gate (TrackOrderViewModel convention).
        viewModelScope.launch {
            SessionManager.expiredTick.collect {
                if (SessionManager.token() == null) {
                    clearRead()
                }
            }
        }
    }

    /* ─── entry: query → resolve → fetch ─── */

    /** Called by the screen on first composition AND on every new query. */
    fun start(query: String?) {
        if (lastQuery == query && _state.value.order != null && readOwnerCurrent()) return
        clearRead(false)
        lastQuery = query ?: ""
        val orderId = orderIdFromQuery(query)
        if (orderId == null) {
            Log.i(TAG, "no orderId in query — no-order state")
            _state.value = OrderDetailUiState(loading = false, hasOrderId = false)
            return
        }
        _state.value = OrderDetailUiState(loading = true, hasOrderId = true, orderId = orderId)
        fetchOrder()
    }

    fun retry() {
        if (!_state.value.hasOrderId) return
        _state.update { it.copy(loading = true, error = "", notFound = false, needsAuth = false) }
        fetchOrder()
    }

    private fun fetchOrder() {
        loadJob?.cancel();receiptJob?.cancel()
        val id=_state.value.orderId
        val token=SessionManager.token()
        val attempt=++readGeneration
        readToken=token;readBuyer=null;readOrigin=null
        _state.update{it.copy(order=null,receipt=null,receiptOpen=false,receiptLoading=false,receiptError="")}
        if(token==null){_state.update{it.copy(loading=false,needsAuth=true)};return}
        loadJob=viewModelScope.launch {
            try {
                val base=ServerConfig.resolve(appContext).trimEnd('/')
                val api=scopedApi(base,token)
                val meResponse=api.create(ProfileApi::class.java).me()
                val profile=meResponse.body()?.takeIf{meResponse.isSuccessful&&it.success}?.data
                if(attempt!=readGeneration||SessionManager.token()!=token)return@launch
                if(profile==null||profile.userType!="buyer"||profile.accountStatus!="active"||profile.id.isBlank()){
                    _state.update{it.copy(loading=false,needsAuth=true,order=null)};return@launch
                }
                val response=api.create(OrderDetailApi::class.java).order(id)
                if(attempt!=readGeneration||SessionManager.token()!=token)return@launch
                val code=response.code()
                if(code==401){_state.update{it.copy(loading=false,needsAuth=true,order=null)};return@launch}
                if(code==404||code==403){_state.update{it.copy(loading=false,notFound=true,order=null)};return@launch}
                val body=response.body()?.takeIf{response.isSuccessful&&it.success}?.data
                val exact=exactBuyerOrderRead(profile,id,body)
                val cachedBuyer=parseBuyerId(SessionManager.userJson())
                if(exact==null||(cachedBuyer!=null&&cachedBuyer!=profile.id)||ServerConfig.cached(appContext)?.trimEnd('/')!=base){
                    _state.update{it.copy(loading=false,error="Could not verify this order for the current buyer. Refresh and try again.",order=null)};return@launch
                }
                readBuyer=profile.id;readOrigin=base;baseUrl=base
                _state.update{it.copy(loading=false,error="",notFound=false,needsAuth=false,order=exact)}
            }catch(e:CancellationException){throw e}catch(_:Exception){
                if(attempt==readGeneration&&SessionManager.token()==token)_state.update{it.copy(loading=false,error="Could not load this order. Check your connection and retry.",order=null)}
            }
        }
    }

    private suspend fun resolveBase(): String =
        baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }

    /* ─── derived money/status mirrors (web verbatim) ─── */

    /** Pure deriveStatus mirror — real sub-order statuses only. */
    fun deriveStatus(order: OrderDetailOrder): String = canonicalOrderDetailStatus(order.subOrders.map { it.status })

    fun verifiedPaid(order: OrderDetailOrder): Double =
        order.payments.filter { it.status == "success" }.sumOf { it.amount }

    fun remainingDue(order: OrderDetailOrder): Double =
        (order.totalAmount - verifiedPaid(order)).coerceAtLeast(0.0)

    fun canCancelOrder(order: OrderDetailOrder): Boolean {
        val submittable = order.paymentStatus == "unpaid" || order.paymentStatus == "partial"
        if (!submittable || order.subOrders.isEmpty()) return false
        return order.subOrders.all {
            val s = (it.status ?: "pending").lowercase(Locale.US)
            s == "pending" || s == "confirmed"
        }
    }

    /* ─── cancel (Task 57-a / 58) ─── */

    fun requestCancelOrder() {
        _state.update {
            it.copy(cancelDialogOpen = true, cancelShipmentId = null, cancelShipmentLabel = "", cancelError = "")
        }
    }

    fun requestCancelShipment(subOrderId: String, label: String) {
        _state.update {
            it.copy(cancelDialogOpen = true, cancelShipmentId = subOrderId, cancelShipmentLabel = label, cancelError = "")
        }
    }

    fun dismissCancel() {
        if (_state.value.cancelling) return
        _state.update { it.copy(cancelDialogOpen = false, cancelShipmentId = null, cancelShipmentLabel = "") }
    }

    fun confirmCancel() {
        val snapshot = _state.value
        val order = snapshot.order ?: return
        if (snapshot.cancelling) return
        _state.update { it.copy(cancelling = true, cancelError = "") }
        viewModelScope.launch {
            try {
                val base = resolveBase()
                val payload = snapshot.cancelShipmentId
                    ?.let { OrderDetailCancelPayload(subOrderIds = listOf(it)) }
                val response = ApiClient.orderDetailApi(base).cancel(order.id, payload)
                val code = response.code()
                if (code == 401) {
                    Log.w(TAG, "cancel 401")
                    _state.update { it.copy(cancelling = false, cancelDialogOpen = false, needsAuth = true) }
                    return@launch
                }
                if (!response.isSuccessful) {
                    val message = parseOrderDetailError(response.errorBody()?.string())
                        ?: "Cancellation failed (HTTP ${code})."
                    Log.w(TAG, "cancel failed http=$code: $message")
                    _state.update { it.copy(cancelling = false, cancelError = message) }
                    return@launch
                }
                val d = response.body()?.data
                val adjusted = d?.totalAmount != null && d.totalBefore != null && d.totalAmount != d.totalBefore
                val notice = buildString {
                    append(if (snapshot.cancelShipmentId != null) "Shipment cancelled" else "Order cancelled")
                    append(" · ${d?.subOrdersCancelled ?: 0} shipment(s) cancelled · stock restored")
                    if (adjusted) append(" · order total now ${formatBdt(d!!.totalAmount)}")
                    if ((d?.paymentsVoided ?: 0) > 0) append(" · ${d!!.paymentsVoided} pending payment reference voided")
                    val remaining = d?.remainingActive ?: 0
                    if (remaining > 0) append(" · ${remaining} shipment(s) remain active")
                }
                Log.i(TAG, "cancel ok: $notice")
                _state.update {
                    it.copy(
                        cancelling = false,
                        cancelDialogOpen = false,
                        cancelShipmentId = null,
                        cancelShipmentLabel = "",
                        cancelNotice = notice,
                        loading = true,
                    )
                }
                fetchOrder()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "cancel network error", e)
                _state.update {
                    it.copy(cancelling = false, cancelError = "Network error while cancelling. Check your connection and retry.")
                }
            }
        }
    }

    /* ─── submit payment (Task 56-b) ─── */

    fun updatePayMethod(idx: Int) = _state.update {
        if (it.paySubmitting || idx !in PAYMENT_METHOD_OPTIONS.indices) it else it.copy(payMethodIdx=idx,payError="")
    }
    fun updatePayAmount(v:String)=_state.update {it.copy(payAmount=v.take(48),payError="")}
    fun updatePayTrxId(v: String) = _state.update { it.copy(payTrxId = v) }
    fun updatePaySender(v: String) = _state.update { it.copy(paySender = v) }
    fun updatePayNote(v: String) = _state.update { it.copy(payNote = v) }

    /** Opening the proof form is read-only; it does not initiate a payment. */
    fun openPayDialog() {
        _state.update {
            it.copy(
                payDialogOpen = true,
                payMethodIdx = 0,
                payAmount = "",
                payTrxId = "",
                paySender = "",
                payNote = "",
                payError = "",
            )
        }
    }

    fun dismissPayDialog() {
        if (_state.value.paySubmitting) return
        _state.update {
            it.copy(payDialogOpen = false, payError = "", payTrxId = "", payAmount = "", paySender = "", payNote = "")
        }
    }

    /** Submit the entered receipt, then verify that the exact row exists on this order. */
    fun submitPayment() {
        val snapshot=_state.value;val order=snapshot.order ?: return
        if(snapshot.paySubmitting || !snapshot.payDialogOpen) return
        val owner=parseBuyerId(SessionManager.userJson())?.takeIf(String::isNotBlank)
        val token=SessionManager.token()
        val origin=ServerConfig.cached(appContext)?.trimEnd('/')
        fun same()=owner!=null && token!=null && origin!=null && SessionManager.token()==token && parseBuyerId(SessionManager.userJson())==owner &&
            ServerConfig.cached(appContext)?.trimEnd('/')==origin && _state.value.order?.id==order.id
        if(!same() || owner!=order.buyerId){_state.update {it.copy(payError="Reopen this order with its buyer account.")};return}
        val amount=proofAmount(snapshot.payAmount,order.proofBalance())
        if(amount==null){_state.update {it.copy(payError="Enter the exact amount on your receipt, in BDT, up to the recorded outstanding balance.")};return}
        val reference=snapshot.payTrxId.trim();val sender=snapshot.paySender.trim()
        if(!TRXID_PATTERN.matches(reference)){_state.update {it.copy(payError="Enter the receipt reference: 6–64 letters, numbers, dashes or underscores.")};return}
        if(sender.isNotEmpty() && !SENDER_PATTERN.matches(sender)){_state.update {it.copy(payError="Sender number must be 6–20 digits, optionally starting with +.")};return}
        if(snapshot.payNote.trim().length>500){_state.update {it.copy(payError="Keep the note within 500 characters.")};return}
        val method=PAYMENT_METHOD_OPTIONS.getOrNull(snapshot.payMethodIdx) ?: return
        if(method.value=="cod" && !order.codProofEligible()){_state.update {it.copy(payError="Cash collection requires the recorded COD intent and delivered shipments.")};return}
        val payload=OrderDetailPaymentSubmitPayload(method=method.value,brand=method.brand,transactionId=reference,amount=amount,
            senderNumber=sender.ifBlank {null},note=snapshot.payNote.trim().ifBlank {null})
        _state.update {it.copy(paySubmitting=true,payError="")}
        viewModelScope.launch {
            try {
                val base=resolveBase()
                if(base.trimEnd('/')!=origin || !same()){_state.update {it.copy(paySubmitting=false,payDialogOpen=false)};return@launch}
                val api=ApiClient.orderDetailApi(base)
                val sent=try {api.submitPayment(order.id,payload)} catch(c:CancellationException){throw c} catch(_:Exception){null}
                if(!same()){_state.update {if(it.order?.id==order.id) it.copy(paySubmitting=false,payDialogOpen=false) else it};return@launch}
                if(sent!=null && !sent.isSuccessful && sent.code()!=409 && sent.code()<500){
                    _state.update {it.copy(paySubmitting=false,payError=parseOrderDetailError(sent.errorBody()?.string()) ?: "Proof was not accepted (HTTP "+sent.code()+").")}
                    return@launch
                }
                val response=sent?.takeIf {it.isSuccessful}?.body()?.takeIf {it.success}?.data
                val ack=response?.takeIf {it.orderNumber==order.orderNumber && it.status=="pending" && !it.paymentId.isNullOrBlank()}
                // A lost response or already-used reference is not success by itself. Read the actual
                // buyer order and match the exact stored reference, method and amount before reporting.
                val check=api.order(order.id)
                val actual=check.body()?.takeIf {check.isSuccessful && it.success}?.data?.takeIf {it.id==order.id && it.buyerId==owner}
                val matched=actual?.matchProof(reference,amount,method.value,ack?.paymentId)
                if(!same()){_state.update {if(it.order?.id==order.id) it.copy(paySubmitting=false,payDialogOpen=false) else it};return@launch}
                if(matched==null || actual==null){_state.update {it.copy(paySubmitting=false,payError="Could not verify that exact reference and amount. Refresh the order before retrying the same reference.")};return@launch}
                val note=if(ack==null) "A matching reference, method and amount are already recorded; no new submission is confirmed."
                    else if(matched.status=="success") "The recorded payment was verified." else "Payment proof recorded for verification. It has not been counted as received."
                _state.update {it.copy(order=actual,paySubmitting=false,payDialogOpen=false,payTrxId="",payAmount="",paySender="",payNote="",payNotice=note)}
            } catch(c:CancellationException){throw c} catch(_:Exception){
                _state.update {it.copy(paySubmitting=false,payError="No confirmed receipt. Refresh the order before retrying the same reference.")}
            }
        }
    }

    /* ─── receipt (Task 128-c) ─── */

    fun openReceipt() {
        val snapshot=_state.value
        val order=snapshot.order?:return
        val token=readToken?:return
        val origin=readOrigin?:return
        if(snapshot.receiptOpen||!readOwnerCurrent())return
        val attempt=readGeneration
        _state.update{it.copy(receiptOpen=true,receiptError="",receipt=null,receiptLoading=true)}
        receiptJob?.cancel()
        receiptJob=viewModelScope.launch{
            try{
                val response=scopedApi(origin,token).create(OrderDetailApi::class.java).receipt(order.id)
                if(attempt!=readGeneration||!readOwnerCurrent()||!_state.value.receiptOpen)return@launch
                val receipt=response.body()?.takeIf{response.isSuccessful&&it.success}?.data?.takeIf{
                    it.id==order.id&&(order.orderNumber.isNullOrBlank()||it.orderNumber==order.orderNumber)
                }
                if(receipt==null){_state.update{it.copy(receiptLoading=false,receiptError="Could not verify the exact order receipt. Try again.",receipt=null)};return@launch}
                _state.update{it.copy(receiptLoading=false,receipt=receipt,receiptError="")}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==readGeneration&&readOwnerCurrent()&&_state.value.receiptOpen)_state.update{it.copy(receiptLoading=false,receiptError="Could not load the receipt. Try again.",receipt=null)}}
        }
    }

    fun dismissReceipt() {
        receiptJob?.cancel()
        _state.update { it.copy(receiptOpen = false, receipt = null, receiptError = "") }
    }

    fun clearNotice() {
        _state.update { it.copy(payNotice = "", cancelNotice = "") }
    }

    companion object {
        private const val TAG = "ZylodOrderDetail"

        /** The web's own client-side patterns (order-detail-page.tsx). */
        val TRXID_PATTERN = Regex("^[A-Za-z0-9\\-_]{6,64}$")
        val SENDER_PATTERN = Regex("^\\+?[0-9]{6,20}$")

        /**
         * Method dropdown entries map to the REAL payments.method enum
         * (prisma: cod|bank_transfer|card|mobile_banking|wallet).
         * bKash/Nagad/Rocket are mobile_banking + a brand — the brand rides
         * in the submit payload exactly as POST payment-submit stores it.
         */
        val PAYMENT_METHOD_OPTIONS: List<OrderDetailMethodOption> = listOf(
            OrderDetailMethodOption("mobile_banking", "bKash", "bKash (mobile banking)"),
            OrderDetailMethodOption("mobile_banking", "Nagad", "Nagad (mobile banking)"),
            OrderDetailMethodOption("mobile_banking", "Rocket", "Rocket (mobile banking)"),
            OrderDetailMethodOption("bank_transfer", null, "Bank transfer"),
            OrderDetailMethodOption("cod", null, "Cash on Delivery"),
        )
    }
}

/** One method-dropdown row (value + optional brand + display label). */
data class OrderDetailMethodOption(
    val value: String,
    val brand: String?,
    val label: String,
)
