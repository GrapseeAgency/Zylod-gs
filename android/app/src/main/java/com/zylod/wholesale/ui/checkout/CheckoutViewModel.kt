package com.zylod.wholesale.ui.checkout

import com.zylod.wholesale.ui.shipping.*
import com.zylod.wholesale.ui.paychoice.*
import android.content.Context
import android.util.Log
import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.AddressDto
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ProfileApi
import com.zylod.wholesale.data.api.CheckoutApi
import com.zylod.wholesale.data.api.CheckoutErrorDto
import com.zylod.wholesale.data.api.CheckoutCouponValidated
import com.zylod.wholesale.data.api.CheckoutCouponValidatePayload
import com.zylod.wholesale.data.api.CheckoutCreatedOrder
import com.zylod.wholesale.data.api.CheckoutQuoteOption
import com.zylod.wholesale.data.api.CheckoutShippingChoice
import com.zylod.wholesale.data.api.CartItemData
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.parseCheckoutError
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.cart.CartStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.Locale
import java.math.BigDecimal
import okhttp3.Authenticator
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

/** Native selected checkout: current server-cart rows, actual account scope,
 * exact supplier shipment terms, explicit unquoted consent, and durable
 * one-key/one-body receipt recovery. The server alone prices/places orders. */
data class CheckoutSupplierGroup(
    val supplierId: String,
    val supplierName: String,
    val items: List<CartItemData>,
    /** Exact purchase hundredths × actual measured kg thousandths. */
    val weightKg: BigDecimal?,
    val subtotal: BigDecimal?,
)

/** Session gate states (Checking never lingers — native reads the session synchronously). */
sealed interface CheckoutAuthState {
    data object Checking : CheckoutAuthState
    data object SignedOut : CheckoutAuthState
    data object Allowed : CheckoutAuthState
}

/** Per-supplier shipping-quote fetch state (loading / options / error). */
@Immutable
data class CheckoutQuoteState(
    val loading: Boolean = false,
    val options: List<CheckoutQuoteOption> = emptyList(),
    val error: String = "",
    val authoritativeMethodId: String? = null,
)

@Immutable
data class CheckoutUiState(
    val authState: CheckoutAuthState = CheckoutAuthState.Checking,
    /** Set on an addresses/orders 401 (or session expiry) — the sign-in wall. */
    val needsAuth: Boolean = false,
    /** These are the actual selected server-cart lines at the last fresh read. */
    val items: List<CartItemData> = emptyList(),
    val cartLoading: Boolean = true,
    val cartError: String = "",
    val intentLoading: Boolean = true,
    val pendingRecovery: Boolean = false,
    internal val receiptCheck: CheckoutReceiptCheck? = null,
    val pendingItemCount: Int = 0,
    val pendingPaymentMethod: String = "",
    val recoveryBlocked: Boolean = false,
    val addressesLoading: Boolean = false,
    val addressesError: String = "",
    val addresses: List<AddressDto> = emptyList(),
    val selectedAddressId: String = "",
    /** null = unknown → the wallet option stays hidden (courtesy probe). */
    val walletBalance: Double? = null,
    /** "" | "wallet" | "bank_transfer" | "mobile_banking" | "cod" — no default. */
    val paymentMethod: String = "",
    val codLocked: Boolean = false,
    val quotes: Map<String, CheckoutQuoteState> = emptyMap(),
    /** supplierId → methodId, pruned when the offer disappears. */
    val shippingChoices: Map<String, String> = emptyMap(),
    val separateShippingAccepted: Boolean = false,
    val purchaseBasisReview: String? = null,
    val purchaseBasisAccepted: Boolean = false,
    val variantIdentityReview: String? = null,
    val variantIdentityAccepted: Boolean = false,
    val couponInput: String = "",
    val couponApplied: CheckoutCouponValidated? = null,
    val couponAppliedDiscount: Double = 0.0,
    val couponError: String = "",
    val couponChecking: Boolean = false,
    val submitting: Boolean = false,
    val error: String = "",
    val orderPlaced: Boolean = false,
    val placedOrder: CheckoutCreatedOrder? = null,
    /** Increments per quote run — the retry affordance's stability key. */
    val quoteTick: Int = 0,
    val shippingChoiceChanged:Boolean=false,
) {
    val subtotal: Double get() = checkoutGroupExactSubtotal(items)?.toDouble() ?: 0.0

    /** Items grouped by supplierId — the per-supplier shipment blocks. */
    val groups: List<CheckoutSupplierGroup>
        get() = items.groupBy { it.supplierId }.map { (supplierId, groupItems) ->
            CheckoutSupplierGroup(
                supplierId = supplierId,
                supplierName = groupItems.first().supplierName.ifBlank { "Supplier" },
                items = groupItems,
                weightKg = checkoutGroupExactWeight(groupItems),
                subtotal = checkoutGroupExactSubtotal(groupItems),
            )
        }

    val selectedAddress: AddressDto?
        get() = addresses.firstOrNull { it.id != null && it.id == selectedAddressId }

    /** Σ over groups WITH a choice of the selected option's price. */
    val shippingFee: Double
        get() = groups.sumOf { group ->
            val methodId = shippingChoices[group.supplierId] ?: return@sumOf 0.0
            quotes[group.supplierId]?.options?.firstOrNull { it.methodId == methodId }?.price ?: 0.0
        }

    val hasAnyShippingChoice: Boolean get() = shippingChoices.isNotEmpty()
    val hasOpenShipping: Boolean get() = groups.any { group -> shippingChoices[group.supplierId] == null }
    val waitingForQuotes: Boolean get() = selectedAddress?.district?.isNotBlank() == true &&
        groups.any { it.weightKg != null && it.subtotal != null && (quotes[it.supplierId] == null || quotes[it.supplierId]?.loading == true) }
    val canPlaceOrder: Boolean get() = !submitting && !cartLoading && !intentLoading && !recoveryBlocked && !pendingRecovery &&
        cartError.isBlank() && items.isNotEmpty() && items.all(::checkoutRowEligible) && selectedAddress != null &&
        paymentMethod.isNotBlank() && !(paymentMethod == "cod" && codLocked) && !waitingForQuotes &&
        (!hasOpenShipping || separateShippingAccepted) && (purchaseBasisReview == null || purchaseBasisAccepted) &&
        (variantIdentityReview == null || variantIdentityAccepted) && !couponChecking && (paymentMethod != "wallet" || walletCanCover)

    val orderTotal: Double get() = subtotal + shippingFee

    val payableTotal: Double get() = maxOf(0.0, orderTotal - couponAppliedDiscount)

    val walletCanCover: Boolean
        get() {
            val balance = walletBalance
            return balance != null && balance >= payableTotal
        }
}

class CheckoutViewModel internal constructor(private val appContext: Context, private val selection: CheckoutSelection = CheckoutSelection(), private val shippingRoute:ShippingRoute=ShippingRoute()) : ViewModel() {
    private val _state = MutableStateFlow(CheckoutUiState())
    val state: StateFlow<CheckoutUiState> = _state.asStateFlow()

    private var baseUrl: String? = null
    private var activeScope: String? = null
    private var verifiedToken: String? = null
    private var selectedIds = selection.ids
    private val attemptStore = CheckoutAttemptStore(appContext)
    private var pendingAttempt: NativeCheckoutAttempt? = null
    /** Actual server-recomputed quote from a definitive fee-change rejection.
     * It may include an authenticated entitlement the public preview cannot
     * know. Retain only for the same cart/address basis until explicitly chosen. */
    private data class RevisedQuote(val supplierId: String, val quote: CheckoutQuoteOption,
        val cartFingerprint: String, val addressId: String)
    private var revisedQuotes: Map<String, RevisedQuote> = emptyMap()
    private var shippingReview:ShippingReview?=null
    private var initialAddressPending=true
    private var addressNeedsReview=false
    private val attemptedRateRestore=mutableSetOf<String>()
    private var contextJob: Job? = null
    private var quoteJob: Job? = null
    private var couponJob: Job? = null
    private var lastValidatedSubtotal: Double? = null

    init {
        recheckGate()
        viewModelScope.launch {
            SessionManager.expiredTick.collect {
                if (SessionManager.token() == null) {
                    quoteJob?.cancel()
                    couponJob?.cancel()
                    _state.update { it.copy(needsAuth = true) }
                }
            }
        }
    }

    /** Resolve the actual authenticated account and endpoint before reading its
     * durable order key. Never resume another host/account's pending intent. */
    fun recheckGate() {
        if (contextJob?.isActive == true || _state.value.submitting || _state.value.orderPlaced) return
        if (SessionManager.token() == null) {
            quoteJob?.cancel(); couponJob?.cancel()
            activeScope = null; baseUrl = null; verifiedToken = null; pendingAttempt = null
            _state.value = CheckoutUiState(authState = CheckoutAuthState.SignedOut, cartLoading = false, intentLoading = false)
            return
        }
        _state.update { it.copy(authState = CheckoutAuthState.Allowed, needsAuth = false, intentLoading = true, cartLoading = true) }
        contextJob = viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(appContext)
                val profileResponse = ApiClient.profileApi(base).me()
                if (profileResponse.code() == 401) {
                    _state.update { it.copy(needsAuth = true, intentLoading = false, cartLoading = false) }
                    return@launch
                }
                val token = SessionManager.token()
                val pinned = if (profileResponse.isSuccessful && token != null) pinnedCheckoutRetrofit(base, token).create(ProfileApi::class.java).me() else null
                val profile = pinned?.takeIf { it.isSuccessful }?.body()?.takeIf { it.success }?.data
                if (token == null || token != SessionManager.token() || profile == null || profile.id.isBlank() || profile.userType != "buyer") {
                    _state.update { it.copy(items = emptyList(), intentLoading = false, cartLoading = false,
                        recoveryBlocked = true, error = "Sign in with your verified buyer account to continue checkout.") }
                    return@launch
                }
                val scope = checkoutAttemptScope(base, profile.id)
                if (activeScope != scope) {
                    quoteJob?.cancel(); couponJob?.cancel()
                    initialAddressPending=true;addressNeedsReview=false;attemptedRateRestore.clear();shippingReview=null
                    selectedIds = selection.ids
                    lastValidatedSubtotal = null
                    pendingAttempt = null
                    revisedQuotes = emptyMap()
                    _state.value = CheckoutUiState(authState = CheckoutAuthState.Allowed)
                }
                baseUrl = base
                activeScope = scope
                verifiedToken = token
                val pendingResult = attemptStore.load(scope)
                if (!currentScope(scope)) return@launch
                if (pendingResult.isFailure) {
                    _state.update { it.copy(intentLoading = false, cartLoading = false, recoveryBlocked = true,
                        error = "Could not read the previous checkout attempt. Check your orders before trying again.") }
                    return@launch
                }
                val pending = pendingResult.getOrNull()
                pendingAttempt = pending
                if (pending != null) selectedIds = pending.cartItemIds
                // A pending commercial filing takes precedence over a new route; never rewrite its address.
                if(pending==null && (shippingRoute.invalid || shippingRoute.handoff!=null)){
                    shippingReview=ShippingHandoffs.get(shippingRoute.handoff,base,profile.id,shippingRoute)
                    if(shippingRoute.invalid || shippingReview==null){
                        _state.update{it.copy(intentLoading=false,cartLoading=false,recoveryBlocked=true,
                            error="আগের ডেলিভারি নির্বাচন আর সক্রিয় নেই। কার্ট থেকে ঠিকানা ও ভাড়া আবার দেখুন।")}
                        return@launch
                    }
                }
                _state.update { it.copy(intentLoading = false, needsAuth = false, recoveryBlocked = false,
                    codLocked = !profile.isEmailVerified && !profile.isPhoneVerified,
                    receiptCheck = null, pendingRecovery = pending != null, pendingItemCount = pending?.cartItemIds?.size ?: 0,
                    pendingPaymentMethod = pending?.let { request ->
                        runCatching { ApiClient.json.decodeFromString(com.zylod.wholesale.data.api.CheckoutCreatePayload.serializer(), request.body).paymentMethod }.getOrDefault("")
                    }.orEmpty(), cartLoading = pending == null, error = "") }
                if (pending != null) {
                    _state.update { it.copy(items = emptyList(), cartLoading = false) }
                    return@launch
                }
                if (selection.recoverOnly) {
                    _state.update { it.copy(items = emptyList(), cartLoading = false,
                        cartError = "No pending checkout for this account. Review My Orders or return to the cart.") }
                    return@launch
                }
                loadSelectedCart(base)
                if (!currentScope(scope)) return@launch
                loadAddresses()
                loadWallet()
            } catch (ce: CancellationException) {
                throw ce
            } catch (_: Exception) {
                _state.update { it.copy(intentLoading = false, cartLoading = false, recoveryBlocked = true,
                    error = "Could not verify your current buyer account. Retry checkout when connected.") }
            }
        }
    }

    private fun pinnedCheckoutRetrofit(base: String, token: String): Retrofit {
        val client = ApiClient.okHttpClient().newBuilder().apply {
            interceptors().clear()
            authenticator(Authenticator.NONE)
            retryOnConnectionFailure(false); followRedirects(false); followSslRedirects(false)
            addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("Authorization", "Bearer $token").build()) }
        }.build()
        return Retrofit.Builder().baseUrl(base.trimEnd('/') + "/").client(client)
            .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
    }

    private fun scopeExists(scope: String?): Boolean = scope != null && scope == activeScope && SessionManager.token() != null

    private suspend fun currentScope(scope: String?): Boolean {
        val token = SessionManager.token()
        if (scope != null && scope == activeScope && token != null) {
            if (token == verifiedToken) return true
            // Legitimate refresh rotation must not discard an identical buyer's
            // checkout. Reverify the replacement credential pinned to /me.
            val base = baseUrl
            if (base != null) {
                val profile = try {
                    val verified = pinnedCheckoutRetrofit(base, token).create(ProfileApi::class.java).me()
                    verified.body()?.takeIf { verified.isSuccessful && it.success }?.data
                } catch (ce: CancellationException) { throw ce }
                catch (_: Exception) { null }
                if (profile != null && profile.id.isNotBlank() && profile.userType == "buyer" &&
                    SessionManager.token() == token && activeScope == scope && checkoutAttemptScope(base, profile.id) == scope) {
                    verifiedToken = token
                    return true
                }
            }
        }
        if (scope == activeScope) _state.update { it.copy(needsAuth = true, items = emptyList(), addresses = emptyList(),
            quotes = emptyMap(), shippingChoices = emptyMap(), separateShippingAccepted = false,
            purchaseBasisReview = null, purchaseBasisAccepted = false, variantIdentityReview = null, variantIdentityAccepted = false) }
        return false
    }

    private suspend fun resolveBase(): String = baseUrl ?: error("Checkout endpoint not verified")

    private suspend fun fetchSelectedCart(base: String): CheckedServerCart {
        selection.error?.let { return CheckedServerCart(emptyList(), it) }
        val scope = activeScope
        if (!currentScope(scope)) return CheckedServerCart(emptyList(), "Sign in again to review your cart.")
        val response = ApiClient.cartApi(base).getCart()
        if (!currentScope(scope)) return CheckedServerCart(emptyList(), "Buyer session changed. Review your cart again.")
        if (response.code() == 401) {
            _state.update { it.copy(needsAuth = true) }
            return CheckedServerCart(emptyList(), "Sign in again to review your cart.")
        }
        val cart = response.body()?.takeIf { response.isSuccessful && it.success }?.data
            ?: return CheckedServerCart(emptyList(), "Could not refresh the actual cart. Check your connection and retry.")
        return checkoutServerSelection(cart, selectedIds)
    }

    private suspend fun loadSelectedCart(base: String) {
        val checked = fetchSelectedCart(base)
        if (selectedIds == null && checked.error == null && checked.items.isNotEmpty()) selectedIds = checked.items.map { it.id }
        val previous = _state.value
        val changed = checkoutCartFingerprint(checked.items) != checkoutCartFingerprint(previous.items)
        val basisChange = checkoutChangedBasis(previous.items, checked.items)
        val optionChange = checkoutChangedVariantIdentity(previous.items, checked.items)
        _state.update { it.copy(items = checked.items, cartLoading = false, cartError = checked.error.orEmpty(),
            purchaseBasisReview = basisChange ?: it.purchaseBasisReview,
            purchaseBasisAccepted = if (basisChange != null) false else it.purchaseBasisAccepted,
            variantIdentityReview = optionChange ?: it.variantIdentityReview,
            variantIdentityAccepted = if (optionChange != null) false else it.variantIdentityAccepted) }
        if (changed) {
            if (_state.value.submitting) {
                removeCoupon()
                _state.update { it.copy(couponError = "Cart terms changed; reapply any coupon before submitting.") }
            } else maybeRevalidateCoupon(_state.value)
            refreshQuotes()
        }
    }

    /* ─── Addresses ─── */

    /** GET api/addresses — 401 flips needsAuth (the web's only real gate). */
    fun loadAddresses() {
        if (_state.value.authState != CheckoutAuthState.Allowed) return
        if (_state.value.addressesLoading) return
        val scope = activeScope ?: return
        if (!scopeExists(scope)) return
        _state.update { it.copy(addressesLoading = true) }
        viewModelScope.launch {
            try {
                if (!currentScope(scope)) return@launch
                val base = resolveBase()
                val response = ApiClient.addressesApi(base).list()
                if (!currentScope(scope)) return@launch
                if (response.code() == 401) {
                    Log.w(TAG, "addresses http=401 — needsAuth")
                    _state.update {
                        it.copy(
                            addressesLoading = false,
                            needsAuth = true,
                            addressesError = "You must be signed in as a buyer before checking out.",
                        )
                    }
                    return@launch
                }
                val body = response.body()
                val rows = body?.takeIf { response.isSuccessful && it.success }?.data.orEmpty()
                if (!response.isSuccessful || body?.success != true) {
                    val message = parseCheckoutError(response.errorBody()?.string())
                        ?: "Could not load addresses (HTTP ${response.code()})"
                    Log.w(TAG, "addresses http=${response.code()}: $message")
                    _state.update { it.copy(addressesLoading = false, addressesError = message) }
                    return@launch
                }
                if (rows.isEmpty()) {
                    if(_state.value.selectedAddressId.isNotBlank()||shippingRoute.addressId!=null)addressNeedsReview=true
                    _state.update {
                        it.copy(
                            addressesLoading = false,
                            addresses = emptyList(),
                            selectedAddressId = "",shippingChoices=emptyMap(),quotes=emptyMap(),separateShippingAccepted=false,
                            addressesError = "No shipping address on file. Add a real delivery address to continue.",
                        )
                    }
                    return@launch
                }
                _state.update { st ->
                    val chosen=if(addressNeedsReview && st.selectedAddressId.isBlank())ResolvedAddress("",true) else resolveCheckoutAddress(rows,st.selectedAddress,st.selectedAddressId,
                        if(initialAddressPending)shippingRoute.addressId else null,if(initialAddressPending)shippingReview?.address else null)
                    if(chosen.changed)addressNeedsReview=true
                    st.copy(addressesLoading=false,addresses=rows,selectedAddressId=chosen.id,
                        addressesError=if(chosen.changed)"নির্বাচিত ঠিকানা বদলেছে বা আর নেই। বর্তমান ঠিকানা বেছে নিন।" else "",
                        shippingChoiceChanged=st.shippingChoiceChanged||chosen.changed)
                }
                // A missing requested address cannot silently become another saved default on a later read.
                if(_state.value.selectedAddressId.isNotBlank())initialAddressPending=false
                refreshQuotes()
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                if (!currentScope(scope)) return@launch
                Log.w(TAG, "addresses fetch failed: ${e.message}")
                _state.update {
                    it.copy(
                        addressesLoading = false,
                        addressesError = "Network error while loading your addresses. Check your connection and retry.",
                    )
                }
            }
        }
    }

    /** Read eligibility without creating a wallet or exposing its account details. */
    private fun loadWallet() {
        val scope=activeScope?:return
        viewModelScope.launch {
            try{
                if(!currentScope(scope))return@launch
                val base=resolveBase();val t=SessionManager.token()?:return@launch
                val r=pinnedCheckoutRetrofit(base,t).create(OrdinaryChoicesApi::class.java).methods()
                if(!currentScope(scope)||SessionManager.token()!=t)return@launch
                val data=r.body()?.takeIf{r.isSuccessful&&it.success}?.data
                val verified=data?.takeIf{checkoutAttemptScope(base,it.ownerId)==scope}?.let{checkedOptions(it.ownerId,it)}
                val balance=verified?.wallet?.takeIf{it.state=="recorded"&&it.currency=="BDT"}?.available
                _state.update{it.copy(walletBalance=balance)}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(scopeExists(scope))_state.update{it.copy(walletBalance=null)}}
        }
    }
    internal fun reviewedPaymentBasis():PaymentBasis?{
        val s=_state.value
        if(s.intentLoading||s.cartLoading||s.needsAuth||s.pendingRecovery||s.recoveryBlocked||s.submitting||s.cartError.isNotBlank()||
            s.items.isEmpty()||s.waitingForQuotes||s.selectedAddress==null||!amountOk(s.payableTotal)||s.payableTotal<=0)return null
        val fp=listOf(checkoutCartFingerprint(s.items),s.selectedAddressId,s.selectedAddress?.revision.orEmpty(),s.quoteTick.toString(),
            s.shippingChoices.toSortedMap().toString(),s.separateShippingAccepted.toString(),s.couponApplied?.code.orEmpty()).joinToString(""){it.length.toString()+":"+it}
        return PaymentBasis(fp,s.payableTotal,s.hasOpenShipping,activeScope?:return null)
    }
    internal fun applyReviewedPayment(c:Choice,b:PaymentBasis,balance:Double?):Boolean{
        if(!scopeExists(activeScope)||SessionManager.token()!=verifiedToken||reviewedPaymentBasis()!=b||c==Choice.Cod&&_state.value.codLocked||
           c==Choice.Wallet&&(balance==null||balance<b.payable))return false
        _state.update{it.copy(walletBalance=balance,paymentMethod=c.wire)}
        return true
    }

    fun selectAddress(id: String) {
        if (_state.value.selectedAddressId == id || _state.value.submitting || _state.value.pendingRecovery || _state.value.addresses.none { it.id == id }) return
        initialAddressPending=false;addressNeedsReview=false;shippingReview=null;attemptedRateRestore.clear()
        _state.update { it.copy(selectedAddressId = id, addressesError="",shippingChoiceChanged=false) }
        refreshQuotes()
    }

    /* ─── Shipping quotes ─── */

    /**
     * One quote request per QUOTABLE group (weightKg != null). Groups without
     * weight get an honest empty state and NO request. Called when the
     * selected address district or the supplier groups change.
     */
    fun refreshQuotes() {
        quoteJob?.cancel()
        val snapshot = _state.value
        if (snapshot.authState != CheckoutAuthState.Allowed || snapshot.needsAuth || snapshot.orderPlaced || snapshot.pendingRecovery) return
        if (!scopeExists(activeScope)) return
        val district = snapshot.selectedAddress?.district?.takeIf(String::isNotBlank)
        val groups = snapshot.groups
        val basis = checkoutCartFingerprint(snapshot.items)
        revisedQuotes = revisedQuotes.filterValues { it.cartFingerprint == basis && it.addressId == snapshot.selectedAddressId }
        val revised = revisedQuotes
        val tick = snapshot.quoteTick + 1
        _state.update { st -> st.copy(quoteTick = tick, shippingChoices = emptyMap(), separateShippingAccepted = false,
            quotes = groups.associate { group -> group.supplierId to CheckoutQuoteState(
                loading = district != null && group.weightKg != null && group.subtotal != null) }) }
        if (district == null || groups.isEmpty()) return
        val scope = activeScope
        quoteJob = viewModelScope.launch {
            try {
                if (!currentScope(scope)) return@launch
                val base = resolveBase()
                for (group in groups) {
                    val weight = group.weightKg ?: continue
                    val subtotal = group.subtotal ?: continue
                    try {
                        val response = ApiClient.checkoutApi(base).quote(district, weight.toPlainString(), subtotal.toPlainString())
                        val body = response.body()
                        val options = body?.data.orEmpty().filter { it.methodId.isNotBlank() && it.methodName.isNotBlank() && validCheckoutQuotePrice(it.price) }
                        val result = if (response.isSuccessful && body?.success == true && body.data != null && options.size == body.data.size) {
                            CheckoutQuoteState(options = options.distinctBy { it.methodId })
                        } else {
                            CheckoutQuoteState(error = parseCheckoutError(response.errorBody()?.string()) ?: "Could not verify the current shipping quote.")
                        }
                        val actual = revised[group.supplierId]?.quote
                        val withRevision = if (actual != null) result.copy(error = "", authoritativeMethodId = actual.methodId,
                            options = listOf(actual) + result.options.filterNot { it.methodId == actual.methodId }) else result
                        applyQuoteResult(scope, tick, group.supplierId, withRevision)
                    } catch (ce: CancellationException) { throw ce }
                    catch (_: Exception) {
                        val actual = revised[group.supplierId]?.quote
                        applyQuoteResult(scope, tick, group.supplierId, if (actual == null) CheckoutQuoteState(error = "Network error while quoting shipping.")
                            else CheckoutQuoteState(options = listOf(actual), authoritativeMethodId = actual.methodId))
                    }
                }
            } catch (ce: CancellationException) { throw ce }
            catch (_: Exception) {
                groups.forEach { applyQuoteResult(scope, tick, it.supplierId, CheckoutQuoteState(error = "Current shipping quote unavailable.")) }
            }
        }
    }

    fun retryQuotes() = refreshQuotes()

    private suspend fun applyQuoteResult(scope: String?, tick: Int, supplierId: String, result: CheckoutQuoteState) {
        if (!currentScope(scope)) return
        _state.update { st ->
            if(st.quoteTick!=tick)st else {
                val old=shippingReview;val restore=old?.chosen?.any{it.supplier==supplierId}==true && supplierId !in attemptedRateRestore && !result.loading
                val matched=if(restore)restoredShippingMethod(old,st.selectedAddress,checkoutCartFingerprint(st.items),supplierId,result.options) else null
                if(restore)attemptedRateRestore+=supplierId
                st.copy(quotes=st.quotes+(supplierId to result),shippingChoices=if(matched==null)st.shippingChoices else st.shippingChoices+(supplierId to matched),
                    shippingChoiceChanged=st.shippingChoiceChanged || restore&&matched==null)
            }
        }
    }

    fun selectShipping(supplierId: String, methodId: String) {
        _state.update { st ->
            val quote = st.quotes[supplierId]
            if (st.submitting || st.pendingRecovery || quote == null || quote.loading || quote.options.none { it.methodId == methodId }) st
            else st.copy(shippingChoices = st.shippingChoices + (supplierId to methodId), separateShippingAccepted = false)
        }
    }

    fun clearShipping(supplierId: String) {
        _state.update { if (it.submitting || it.pendingRecovery) it else it.copy(shippingChoices = it.shippingChoices - supplierId, separateShippingAccepted = false) }
    }

    fun acceptVariantIdentity(accepted: Boolean) {
        _state.update { if (it.submitting || it.pendingRecovery || it.cartError.isNotBlank() || it.variantIdentityReview == null) it
            else it.copy(variantIdentityAccepted = accepted) }
    }

    fun acceptPurchaseBasis(accepted: Boolean) {
        _state.update { if (it.submitting || it.pendingRecovery || it.cartError.isNotBlank() || it.purchaseBasisReview == null) it
            else it.copy(purchaseBasisAccepted = accepted) }
    }

    fun acceptSeparateShipping(accepted: Boolean) {
        _state.update { if (it.submitting || it.pendingRecovery || it.waitingForQuotes) it else it.copy(separateShippingAccepted = accepted) }
    }

    /* ─── Payment ─── */

    /** Only sets "wallet" when the balance actually covers the order. */
    fun selectPaymentMethod(method: String) {
        if (_state.value.submitting || _state.value.pendingRecovery || method !in setOf("wallet", "bank_transfer", "mobile_banking", "cod")) return
        if (method == "wallet" && !_state.value.walletCanCover || method=="cod" && _state.value.codLocked) return
        _state.update { it.copy(paymentMethod = method) }
    }

    /* ─── Coupon ─── */

    fun setCouponInput(value: String) {
        _state.update { it.copy(couponInput = value) }
    }

    /**
     * Trim + uppercase, then POST api/coupons/validate against the CURRENT
     * subtotal. Manual entry (the Apply button) and the automatic
     * subtotal-change revalidation share this one path.
     */
    fun applyCoupon(rawCode: String) {
        val code = rawCode.trim().uppercase(Locale.US)
        if (code.isEmpty()) {
            _state.update { it.copy(couponError = "Enter a coupon code first.") }
            return
        }
        if (_state.value.couponChecking || _state.value.submitting || _state.value.pendingRecovery) return
        val scope = activeScope ?: return
        if (!scopeExists(scope)) return
        val orderAmount = _state.value.subtotal
        _state.update { it.copy(couponChecking = true, couponError = "") }
        couponJob?.cancel()
        couponJob = viewModelScope.launch {
            try {
                if (!currentScope(scope)) return@launch
                val base = resolveBase()
                val response = ApiClient.checkoutApi(base)
                    .validateCoupon(CheckoutCouponValidatePayload(code = code, orderAmount = orderAmount))
                if (!currentScope(scope)) return@launch
                if (_state.value.subtotal != orderAmount) {
                    _state.update { it.copy(couponChecking = false, couponApplied = null, couponAppliedDiscount = 0.0,
                        couponError = "Cart terms changed; apply the coupon again.") }
                    return@launch
                }
                val body = response.body()
                if (!response.isSuccessful || body?.valid != true) {
                    val message = parseCheckoutError(response.errorBody()?.string())
                        ?: "Coupon could not be validated (HTTP ${response.code()})."
                    Log.w(TAG, "coupon rejected http=${response.code()}: $message")
                    _state.update {
                        it.copy(
                            couponChecking = false,
                            couponApplied = null,
                            couponAppliedDiscount = 0.0,
                            couponError = message,
                        )
                    }
                    return@launch
                }
                val validated = body.data
                val discount = validated?.discountAmount ?: 0.0
                Log.i(TAG, "coupon accepted code=${validated?.code} discount=$discount")
                lastValidatedSubtotal = orderAmount
                _state.update {
                    it.copy(
                        couponChecking = false,
                        couponApplied = validated,
                        couponAppliedDiscount = discount,
                        couponError = "",
                    )
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                if (!currentScope(scope)) return@launch
                Log.w(TAG, "coupon validate failed: ${e.message}")
                _state.update {
                    it.copy(
                        couponChecking = false,
                        couponError = "Network error while validating the coupon. Check your connection and retry.",
                    )
                }
            }
        }
    }

    fun removeCoupon() {
        lastValidatedSubtotal = null
        _state.update {
            it.copy(
                couponApplied = null,
                couponAppliedDiscount = 0.0,
                couponError = "",
                couponChecking = false,
            )
        }
    }

    /** Web parity: a coupon that was applied is silently re-validated when the subtotal moves. */
    private fun maybeRevalidateCoupon(snapshot: CheckoutUiState) {
        val applied = snapshot.couponApplied ?: return
        val code = applied.code
        if (code.isBlank()) return
        val last = lastValidatedSubtotal
        if (last != null && last == snapshot.subtotal) return
        applyCoupon(code)
    }

    /* ─── Exact selected intent and receipt recovery ─── */

    fun placeOrder() {
        val snapshot = _state.value
        if (snapshot.pendingRecovery) { recoverPending(); return }
        if (!snapshot.canPlaceOrder) {
            _state.update { it.copy(error = "Review the selected cart, address, payment and current shipping terms before placing the order.") }
            return
        }
        val scope = activeScope ?: return
        val displayedFingerprint = checkoutCartFingerprint(snapshot.items)
        _state.update { it.copy(submitting = true, error = "") }
        viewModelScope.launch {
            try {
                val base = resolveBase()
                // Use actual current selected rows, not a stale client price.
                val fresh = fetchSelectedCart(base)
                if (!currentScope(scope)) return@launch
                val current = _state.value
                if (fresh.error != null || checkoutCartFingerprint(fresh.items) != displayedFingerprint) {
                    val basisChange = checkoutChangedBasis(snapshot.items, fresh.items)
                    val optionChange = checkoutChangedVariantIdentity(snapshot.items, fresh.items)
                    _state.update { it.copy(items = fresh.items, cartError = fresh.error.orEmpty(),
                        purchaseBasisReview = basisChange ?: it.purchaseBasisReview,
                        purchaseBasisAccepted = if (basisChange != null) false else it.purchaseBasisAccepted,
                        variantIdentityReview = optionChange ?: it.variantIdentityReview,
                        variantIdentityAccepted = if (optionChange != null) false else it.variantIdentityAccepted,
                        error = basisChange ?: optionChange ?: "Your selected cart terms changed. Review the current terms and try again.") }
                    removeCoupon()
                    refreshQuotes()
                    return@launch
                }
                if (current.selectedAddressId != snapshot.selectedAddressId || current.paymentMethod != snapshot.paymentMethod ||
                    current.shippingChoices != snapshot.shippingChoices || current.separateShippingAccepted != snapshot.separateShippingAccepted ||
                    current.purchaseBasisReview != snapshot.purchaseBasisReview || current.purchaseBasisAccepted != snapshot.purchaseBasisAccepted ||
                    current.variantIdentityReview != snapshot.variantIdentityReview || current.variantIdentityAccepted != snapshot.variantIdentityAccepted ||
                    current.couponApplied?.code != snapshot.couponApplied?.code || current.quoteTick != snapshot.quoteTick) {
                    _state.update { it.copy(error = "Checkout changed while refreshing. Please review and confirm again.") }
                    return@launch
                }
                val addressResponse = ApiClient.addressesApi(base).list()
                if (!currentScope(scope)) return@launch
                val addresses = addressResponse.body()?.takeIf { addressResponse.isSuccessful && it.success }?.data
                if (addresses == null || addresses.firstOrNull { it.id == snapshot.selectedAddressId } != snapshot.selectedAddress) {
                    _state.update { it.copy(error = "Delivery address changed or could not be verified. Review it again before placing the order.") }
                    loadAddresses()
                    return@launch
                }
                val choices = snapshot.shippingChoices.entries.map { (supplierId, methodId) ->
                    CheckoutShippingChoice(supplierId, methodId, snapshot.quotes[supplierId]?.options?.firstOrNull { it.methodId == methodId }?.price)
                }
                val district = snapshot.selectedAddress?.district
                for (choice in choices) {
                    val group = snapshot.groups.firstOrNull { it.supplierId == choice.supplierId }
                    val weight = group?.weightKg
                    val subtotal = group?.subtotal
                    if (district.isNullOrBlank() || weight == null || subtotal == null || !validCheckoutQuotePrice(choice.expectedPrice)) {
                        _state.update { it.copy(error = "The selected shipping quote is no longer valid. Choose shipping again.") }
                        refreshQuotes(); return@launch
                    }
                    val checked = ApiClient.checkoutApi(base).quote(district, weight.toPlainString(), subtotal.toPlainString())
                    if (!currentScope(scope)) return@launch
                    val observed = checked.body()?.takeIf { checked.isSuccessful && it.success }?.data?.firstOrNull { it.methodId == choice.methodId }
                    val authoritative = revisedQuotes[choice.supplierId]?.takeIf { it.quote.methodId == choice.methodId &&
                        it.cartFingerprint == displayedFingerprint && it.addressId == snapshot.selectedAddressId }
                    val expectedVerified = if (authoritative != null) sameCheckoutQuotePrice(choice.expectedPrice, authoritative.quote.price)
                        else sameCheckoutQuotePrice(choice.expectedPrice, observed?.price)
                    if (!expectedVerified) {
                        _state.update { it.copy(error = "The quoted shipping fee changed or could not be verified. Review the new shipping options before confirming.") }
                        refreshQuotes(); return@launch
                    }
                }
                val afterQuote = _state.value
                if (afterQuote.selectedAddressId != snapshot.selectedAddressId || afterQuote.paymentMethod != snapshot.paymentMethod ||
                    afterQuote.shippingChoices != snapshot.shippingChoices || afterQuote.separateShippingAccepted != snapshot.separateShippingAccepted ||
                    afterQuote.purchaseBasisReview != snapshot.purchaseBasisReview || afterQuote.purchaseBasisAccepted != snapshot.purchaseBasisAccepted ||
                    afterQuote.variantIdentityReview != snapshot.variantIdentityReview || afterQuote.variantIdentityAccepted != snapshot.variantIdentityAccepted ||
                    afterQuote.couponApplied?.code != snapshot.couponApplied?.code || afterQuote.quoteTick != snapshot.quoteTick) {
                    _state.update { it.copy(error = "Checkout changed while verifying shipping. Please review and confirm again.") }
                    return@launch
                }
                if(shippingRoute.handoff!=null && snapshot.selectedAddress?.revision.isNullOrBlank()){
                    _state.update{it.copy(error="এই সার্ভারে ঠিকানার সংস্করণ যাচাই করা যায়নি। যাচাই ছাড়া অর্ডার জমা হয়নি।")}
                    return@launch
                }
                val intent = buildCheckoutAttempt(ApiClient.json, fresh.items, snapshot.selectedAddressId, snapshot.paymentMethod,
                    snapshot.couponApplied?.code, choices, snapshot.separateShippingAccepted,expectedAddressRevision=snapshot.selectedAddress?.revision)
                if (!attemptStore.save(scope, intent)) {
                    _state.update { it.copy(recoveryBlocked = true,
                        error = "Could not safely save this checkout attempt. Reload checkout to recover any previous attempt.") }
                    return@launch
                }
                pendingAttempt = intent
                _state.update { it.copy(receiptCheck = null, pendingRecovery = true, pendingItemCount = intent.cartItemIds.size,
                    pendingPaymentMethod = snapshot.paymentMethod) }
                sendAttempt(base, scope, intent, readingReceipt = false)
            } catch (ce: CancellationException) { throw ce }
            catch (_: Exception) {
                _state.update { it.copy(error = if (it.pendingRecovery) "Order outcome not confirmed. Retry the same checkout to recover its receipt." else "Could not refresh checkout. Try again when connected.") }
            } finally { _state.update { it.copy(submitting = false) } }
        }
    }

    fun recoverPending() {
        val intent = pendingAttempt ?: return
        val scope = activeScope ?: return
        if (_state.value.submitting || _state.value.recoveryBlocked || _state.value.needsAuth) return
        _state.update { it.copy(submitting = true, error = "") }
        viewModelScope.launch {
            try { sendAttempt(resolveBase(), scope, intent, readingReceipt = true) }
            catch (ce: CancellationException) { throw ce }
            catch (_: Exception) { if (activeScope == scope) _state.update { it.copy(receiptCheck = CheckoutReceiptCheck.UNAVAILABLE, error = "") } }
            finally { _state.update { it.copy(submitting = false) } }
        }
    }

    private suspend fun sendAttempt(base: String, scope: String, intent: NativeCheckoutAttempt, readingReceipt: Boolean) {
        // Confirm current account scope, even when retrying after sign-in.
        val token = SessionManager.token()
        if (token == null || activeScope != scope) { _state.update { it.copy(needsAuth = true) }; return }
        val pinned = pinnedCheckoutRetrofit(base, token)
        val profileResponse = pinned.create(ProfileApi::class.java).me()
        val profile = profileResponse.body()?.takeIf { profileResponse.isSuccessful && it.success }?.data
        if (profileResponse.code() == 401) { _state.update { it.copy(needsAuth = true) }; return }
        if (profile == null || profile.id.isBlank() || profile.userType != "buyer" || checkoutAttemptScope(base, profile.id) != scope || activeScope != scope || SessionManager.token() != token) {
            _state.update { it.copy(needsAuth = true, error = "Sign in to the buyer account that started this checkout.") }
            return
        }
        verifiedToken = token
        val checkout=pinned.create(CheckoutApi::class.java)
        val frozen=ApiClient.json.decodeFromString(com.zylod.wholesale.data.api.CheckoutCreatePayload.serializer(),intent.body)
        val requestBody=intent.body.toRequestBody("application/json".toMediaType())
        // Pick solely from the frozen body, including after lost acknowledgement.
        val response=if(readingReceipt) checkout.originalCartReceipt(intent.key,requestBody)
            else if(frozen.expectedShippingAddressRevision!=null)checkout.createOrderAtReviewedAddress(intent.key,requestBody)
            else checkout.createOrder(intent.key,requestBody)
        if (activeScope != scope) return
        // A rotated token may still represent the same buyer. Verify it
        // again before using the receipt or releasing the durable old key.
        if (SessionManager.token() != token) {
            val currentToken = SessionManager.token()
            val currentProfile = currentToken?.let { newToken ->
                val identity = pinnedCheckoutRetrofit(base, newToken).create(ProfileApi::class.java).me()
                identity.body()?.takeIf { identity.isSuccessful && it.success }?.data
            }
            if (currentToken == null || currentToken != SessionManager.token() || currentProfile == null ||
                currentProfile.id.isBlank() || checkoutAttemptScope(base, currentProfile.id) != scope) {
                _state.update { it.copy(needsAuth = true, error = "The buyer session changed. Recover this saved checkout from the original account.") }
                return
            }
            verifiedToken = currentToken
        }
        if (!currentScope(scope)) return
        val status = response.code()
        val receipt = response.body()?.takeIf { response.isSuccessful && it.success }?.data
        if (receipt != null && (!readingReceipt || status==200) &&
            originalReceiptMatches(receipt.orderId,receipt.orderNumber,receipt.totalAmount,receipt.shippingFee,receipt.paymentMethod,frozen.paymentMethod)) {
            // Fresh 201 and replayed 200 return the same authoritative order.
            // Never clear the buyer's different/unselected current cart lines.
            CartStore.removeItems(intent.cartItemIds.toSet())
            attemptStore.clear(scope, intent.key)
            pendingAttempt = null
            revisedQuotes = emptyMap()
            _state.update { it.copy(pendingRecovery = false, pendingItemCount = 0,
                placedOrder = receipt, orderPlaced = true, error = "") }
            return
        }
        val rawError = response.errorBody()?.string()
        val rejection = rawError?.let { runCatching { ApiClient.json.decodeFromString(CheckoutErrorDto.serializer(), it) }.getOrNull() }
        val message = rejection?.error
        if (status == 401) {
            _state.update { it.copy(needsAuth = true, error = message ?: "Sign in to recover this checkout.") }
            return
        }
        if (readingReceipt) {
            // Even a structured 404 only says that the server saw no receipt at
            // this instant. A prior write can still settle. Keep the original key.
            _state.update { it.copy(receiptCheck = receiptReadFailure(status, rejection?.code), error = "") }
            return
        }
        if (!checkoutDefinitiveRejection(status, message)) {
            _state.update { it.copy(error = message ?: "Order outcome not confirmed. Retry the same checkout to recover its receipt.") }
            return
        }
        // Only an actual definitive rejection releases the key. Any changed
        // basket or quote is reviewed explicitly before a fresh order attempt.
        if (!attemptStore.clear(scope, intent.key)) {
            _state.update { it.copy(error = "Could not release the rejected checkout safely. Retry recovery before placing another order.") }
            return
        }
        pendingAttempt = null
        val rejectedPayload = runCatching { ApiClient.json.decodeFromString(com.zylod.wholesale.data.api.CheckoutCreatePayload.serializer(), intent.body) }.getOrNull()
        selectedIds = intent.cartItemIds
        if(rejection?.code=="shipping_address_changed"){
            addressNeedsReview=true;initialAddressPending=false;shippingReview=null;attemptedRateRestore.clear()
            _state.update{it.copy(selectedAddressId="",addresses=emptyList(),addressesError="ঠিকানা বদলেছে। আবার বেছে নিন।",
                shippingChoices=emptyMap(),quotes=emptyMap(),separateShippingAccepted=false,shippingChoiceChanged=true)}
        }
        val basisChange = if (rejection?.code == "PURCHASE_BASIS_CHANGED")
            checkoutBasisReviewMessage(rejection.expectedPurchaseBasis, rejection.currentPurchaseBasis) else null
        val optionChange = if (rejection?.code == "VARIANT_IDENTITY_CHANGED")
            checkoutVariantReviewMessage(rejection.expectedVariantIdentity, rejection.currentVariantIdentity) else null
        _state.update { st -> st.copy(pendingRecovery = false, pendingItemCount = 0, pendingPaymentMethod = "",
            selectedAddressId = if(rejection?.code=="shipping_address_changed")"" else rejectedPayload?.shippingAddressId ?: st.selectedAddressId,
            paymentMethod = if (status == 402 || rejection?.code=="wallet_currency_unsupported") "" else (rejectedPayload?.paymentMethod ?: st.paymentMethod),
            shippingChoices = emptyMap(), separateShippingAccepted = false,
            purchaseBasisReview = basisChange ?: st.purchaseBasisReview,
            purchaseBasisAccepted = if (basisChange != null) false else st.purchaseBasisAccepted,
            variantIdentityReview = optionChange ?: st.variantIdentityReview,
            variantIdentityAccepted = if (optionChange != null) false else st.variantIdentityAccepted,
            error = when (rejection?.code) {
                "wallet_currency_unsupported" -> "এই ওয়ালেট থেকে টাকায় মূল্য পরিশোধ করা যায় না। অন্য পদ্ধতি বেছে নিন।"
                "SHIPPING_QUOTE_CHANGED" -> "The courier fee changed. Review the new quote and explicitly confirm again."
                "PURCHASE_BASIS_CHANGED" -> basisChange ?: "The purchase unit changed. Review the actual current goods."
                "VARIANT_IDENTITY_CHANGED" -> optionChange ?: "The selected option changed. Review the actual current option."
                "PRODUCT_PRICE_CHANGED" -> {
                    val previous = rejection.expectedUnitPrice?.takeIf { it.isFinite() && it > 0.0 }
                    val current = rejection.currentUnitPrice?.takeIf { it.isFinite() && it > 0.0 }
                    if (previous != null && current != null) "A product's unit price changed from ৳${BigDecimal.valueOf(previous).stripTrailingZeros().toPlainString()} to ৳${BigDecimal.valueOf(current).stripTrailingZeros().toPlainString()}. Review current goods and shipping before confirming again."
                    else "A product price changed. Review current goods and shipping before confirming again."
                }
                else -> message ?: "Order rejected (HTTP $status). Review checkout and try again."
            }) }
        val lowered = message.orEmpty().lowercase(Locale.US)
        if (lowered.contains("coupon")) removeCoupon()
        loadSelectedCart(base)
        if (!currentScope(scope)) return
        if (rejection?.code == "SHIPPING_QUOTE_CHANGED") {
            val actual = rejection.currentQuote
            val supplier = rejection.supplierId
            val basis = checkoutCartFingerprint(_state.value.items)
            revisedQuotes = revisedQuotes.filterValues { it.cartFingerprint == basis && it.addressId == _state.value.selectedAddressId }
            if (supplier != null) {
                revisedQuotes = revisedQuotes - supplier
                if (actual != null && actual.methodId == rejection.methodId && validCheckoutQuotePrice(actual.price) &&
                    _state.value.groups.any { it.supplierId == supplier }) revisedQuotes = revisedQuotes +
                    (supplier to RevisedQuote(supplier, actual, basis, _state.value.selectedAddressId))
            }
        } else revisedQuotes = emptyMap()
        // Rejected quote/stock/pricing may need a fresh explicit choice.
        refreshQuotes()
        loadAddresses()
        loadWallet()
    }

    private companion object {
        const val TAG = "ZylodCheckout"
    }
}
