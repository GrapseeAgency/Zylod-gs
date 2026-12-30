package com.zylod.wholesale.ui.rfq

import android.content.Context
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ApiEnvelope
import com.zylod.wholesale.data.api.AddressDto
import com.zylod.wholesale.data.api.AddressesApi
import com.zylod.wholesale.data.api.ProfileApi
import com.zylod.wholesale.data.api.RfqApi
import com.zylod.wholesale.data.api.RfqConvertRequest
import com.zylod.wholesale.data.api.RfqAwardRequest
import com.zylod.wholesale.data.api.RfqRowDto
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.UserProfileSeed
import com.zylod.wholesale.data.api.parseErrorBody
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.security.MessageDigest

/**
 * Buyer RFQ VM — GET api/rfq?role=buyer as the payload of record for pageId
 * "rfq-list" (RouteOwnership row renders [RfqListScreen] through
 * NativePageRegistry; the handler scopes rows by the authenticated user's
 * buyerId — rfq/route.ts, verified).
 *
 *  - PAGINATION + FILTER: page/limit (limit ≤ 50 server clamp, this VM asks
 *    20) plus the handler's status param (open|quoted|awarded|closed|
 *    expired; null = all). A filter change resets to page 1 and re-fetches;
 *    loadMore appends the next page with a keyed dedup so a double-tap can
 *    never duplicate a row (AdminUsersViewModel convention).
 *  - AUTH: no token → no call at all, the honest needsAuth gate (the
 *    OrdersViewModel convention — RFQs are never a hard redirect to login).
 *    A 401 on any call means a real end of session (the shared OkHttp
 *    authenticator has already attempted one token refresh by then) →
 *    needsAuth; SessionManager.expiredTick moves an open screen there too.
 *  - EXPAND-TO-DETAIL: tapping a card fetches the actual complete detail
 *    every time; list-only or stale revisions cannot be awarded.
 *  - AWARD: PATCH api/rfq/{id}/quotes/{quoteId} body { action: accept |
 *    reject, expectedRevision } — NEVER mutates rows optimistically; after the server
 *    confirms, the detail AND the list re-pull so every rendered status is
 *    a wire fact. 409 texts ("Cannot accept quotes on an RFQ with status
 *    …", "Quote already accepted") surface VERBATIM as the action message.
 *  - CONVERT: complete actual accepted terms, an owned selected address and
 *    explicit separate delivery agreement are required by the current API.
 *    Submit once through the verified buyer's exact authenticated context;
 *    read the linked order after ambiguous responses before allowing retry.
 *  - OFFLINE (DealsViewModel degrade convention): on failure, renderable
 *    data survives — in-memory rows first, then the device-saved cache
 *    (SharedPreferences "zylod_config"/"native_rfq_list_cache_v2", scoped
 *    to the verified buyer, origin and credential, after a successful page pull) — and the state flips
 *    offline/offlineFromCache so the screen shows its saved-data banner.
 *
 * SERIALIZATION NOTE (the dc74841 lesson): everything persisted to prefs is
 * @Serializable — [CachedRfqListPage] and its List<RfqRowDto> field
 * (RfqRowDto and every nested DTO already are, with defaults).
 */
data class RfqListUiState(
    val loading: Boolean = true,
    /** A silent re-pull with rows already on screen (no spinner swap). */
    val refreshing: Boolean = false,
    val loadingMore: Boolean = false,
    val rows: List<RfqRow> = emptyList(),
    val page: Int = 1,
    val totalPages: Int = 1,
    val total: Int = 0,
    /** Committed status filter: "" = all, else the rfqs.status enum value. */
    val statusFilter: String = "",
    /** The expanded card's rfq id (null = every card collapsed). */
    val expandedRfqId: String? = null,
    /** The last fetched detail — shown under the card whose id matches. */
    val detail: RfqDetail? = null,
    val detailLoading: Boolean = false,
    /** The quote whose accept/reject PATCH is in flight (per-row progress). */
    val awardInFlightQuoteId: String? = null,
    /** The RFQ whose convert-order POST is in flight. */
    val convertingRfqId: String? = null,
    val conversion: RfqConversionState? = null,
    /** One-shot award/convert feedback — surfaced as a snackbar, then cleared. */
    val actionMessage: String? = null,
    /** Set only when nothing is renderable (no network AND no saved RFQs). */
    val error: String? = null,
    /** The visible rows are the last LIVE fetch, connection lost since. */
    val offline: Boolean = false,
    /** The visible rows came from the saved disk cache (first load offline). */
    val offlineFromCache: Boolean = false,
    /** Signed out (no token, or a 401 after the refresh attempt) — the gate. */
    val needsAuth: Boolean = false,
)

data class RfqConversionState(
    val rfqId: String,
    val loading: Boolean = true,
    val terms: RfqConversionTerms? = null,
    val addresses: List<AddressDto> = emptyList(),
    val selectedAddressId: String? = null,
    val shippingAgreedSeparately: Boolean = false,
    val submitting: Boolean = false,
    val statusUnknown: Boolean = false,
    val error: String? = null,
) {
    val canSubmit: Boolean get() = !loading && !submitting && !statusUnknown && terms != null &&
        addresses.any { it.id != null && it.id == selectedAddressId && it.userId == terms.buyerId } && shippingAgreedSeparately
}

private data class RfqBuyerSession(val base: String, val token: String, val buyerId: String)
private data class RfqListVisibility(val ownerId: String, val origin: String, val credentialStamp: String)
private fun rfqCredentialStamp(token: String): String = MessageDigest.getInstance("SHA-256")
    .digest(token.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it.toInt() and 0xff) }
private fun RfqBuyerSession.visibility() = RfqListVisibility(buyerId, base.trimEnd('/'), rfqCredentialStamp(token))
private class RfqReviewException(override val message: String, val auth: Boolean = false) : Exception(message)

class RfqListViewModel(private val appContext: Context, private val notice: NoticeRfqRequest? = null) : ViewModel() {

    private val _state = MutableStateFlow(RfqListUiState())
    val state: StateFlow<RfqListUiState> = _state.asStateFlow()

    private var fetchJob: Job? = null
    private var moreJob: Job? = null
    private var detailJob: Job? = null
    private var conversionJob: Job? = null
    private var conversionSession: RfqBuyerSession? = null
    private var listSession: RfqBuyerSession? = null
    private var visibleScope: RfqListVisibility? = null

    init {
        // 401→refresh→logout chain: a dropped session moves the screen to
        // the sign-in gate (OrdersViewModel convention) instead of a stale
        // list that would 401 on every follow-up action.
        viewModelScope.launch {
            SessionManager.expiredTick.collect {
                if (SessionManager.token() == null) {
                    conversionJob?.cancel(); conversionSession = null; listSession = null; visibleScope = null
                    _state.value = RfqListUiState(loading = false, needsAuth = true, statusFilter = _state.value.statusFilter)
                }
            }
        }
    }

    /** Entry pull (AdminUsersViewModel convention: called on EVERY entry). */
    fun load() {
        if (fetchJob?.isActive == true) return
        startPage1Load()
    }

    /** Silent re-pull — same semantics, named for pull-to-refresh parity. */
    fun refresh() = load()

    fun retry() = load()

    /** Next page append — guarded so concurrent taps cannot double-fetch. */
    fun loadMore() {
        if (clearPreviousRowsIfNeeded()) { startPage1Load(); return }
        val s = _state.value
        if (fetchJob?.isActive == true || moreJob?.isActive == true) return
        if (s.loading || s.loadingMore || s.page <= 0 || s.page >= s.totalPages) return
        _state.update { it.copy(loadingMore = true) }
        moreJob = viewModelScope.launch { fetchPage(s.page + 1, replace = false) }
    }

    /** Status chip — resets pagination to page 1 and re-fetches. */
    fun setStatusFilter(status: String) {
        if (_state.value.statusFilter == status) return
        _state.update { it.copy(statusFilter = status) }
        startPage1Load()
    }

    /**
     * Tap-to-expand: clear the previous details and fetch the complete
     * current quote revisions before enabling decisions.
     */
    fun toggleExpand(rfqId: String?) {
        val current = _state.value.expandedRfqId
        if (rfqId == null || rfqId.isBlank()) return
        detailJob?.cancel()
        if (current == rfqId) {
            _state.update { it.copy(expandedRfqId = null, detailLoading = false, detail = null) }
            return
        }
        // Every expanded decision surface starts from actual current detail,
        // not a list's five embedded or previously cached quote revisions.
        _state.update { it.copy(expandedRfqId = rfqId, detail = null, detailLoading = true) }
        fetchDetail(rfqId)
    }

    fun clearActionMessage() {
        _state.update { it.copy(actionMessage = null) }
    }

    /** An exact credential-bound buyer context for a decision that awards
     * goods or creates a real unpaid order. No late-bound bearer may move a
     * reviewed write into another account. */
    private fun pinned(session: RfqBuyerSession): Retrofit = pinned(session.base, session.token)

    private fun pinned(base: String, token: String): Retrofit {
        val client = ApiClient.okHttpClient().newBuilder().apply {
            interceptors().clear()
            authenticator(Authenticator.NONE)
            addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("Authorization", "Bearer $token").build()) }
        }.build()
        return Retrofit.Builder().baseUrl(base.trimEnd('/') + "/").client(client)
            .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
    }

    private suspend fun verifiedBuyer(): RfqBuyerSession {
        val base = ServerConfig.resolve(appContext)
        // A read-only shared profile request may recover an expired token.
        // Afterwards the actual profile and all decision requests are pinned.
        val recovered = ApiClient.profileApi(base).me()
        if (!recovered.isSuccessful) throw RfqReviewException(
            if (recovered.code() == 401 || recovered.code() == 403) "Sign in as a buyer to review this request."
            else "Could not verify the current buyer (HTTP ${recovered.code()}).",
            recovered.code() == 401 || recovered.code() == 403)
        val token = SessionManager.token() ?: throw RfqReviewException("Sign in as a buyer to review this request.", true)
        val profile = pinned(base, token).create(ProfileApi::class.java).me()
        if (!profile.isSuccessful) throw RfqReviewException(
            if (profile.code() == 401 || profile.code() == 403) "Sign in to the buyer account that owns this RFQ."
            else "Could not verify the current buyer (HTTP ${profile.code()}).",
            profile.code() == 401 || profile.code() == 403)
        val buyer = profile.body()?.takeIf { it.success }?.data
        if (buyer == null || buyer.id.isBlank() || buyer.userType != "buyer" || SessionManager.token() != token)
            throw RfqReviewException("Sign in to the buyer account that owns this RFQ.", true)
        return RfqBuyerSession(base, token, buyer.id)
    }

    private fun ensureCurrent(session: RfqBuyerSession) {
        if (SessionManager.token() != session.token || ServerConfig.cached(appContext)?.trimEnd('/') != session.base.trimEnd('/'))
            throw RfqReviewException("Your account or marketplace connection changed. Reopen this review before confirming.", true)
    }

    private suspend fun actualDetail(session: RfqBuyerSession, rfqId: String): RfqDetail {
        ensureCurrent(session)
        val response = pinned(session).create(RfqApi::class.java).detail(rfqId)
        ensureCurrent(session)
        val body = response.body()
        val detail = body?.takeIf { response.isSuccessful && it.success }?.toRfqDetail()
        if (detail == null) throw RfqReviewException(parseErrorBody(response.errorBody()).error ?: body?.error
            ?: "Could not load the actual RFQ (HTTP ${response.code()}).", response.code() == 401)
        if (detail.id != rfqId || detail.buyerId != session.buyerId) throw RfqReviewException("This request does not belong to your current buyer account.", true)
        if(notice!=null && rfqId==notice.rfqId) return detail.forNotice(notice)
            ?: throw RfqReviewException("The quote in this notice is no longer available.")
        return detail
    }

    private suspend fun actualAddresses(session: RfqBuyerSession): List<AddressDto> {
        ensureCurrent(session)
        val response = pinned(session).create(AddressesApi::class.java).list()
        ensureCurrent(session)
        val body = response.body()?.takeIf { response.isSuccessful && it.success }
            ?: throw RfqReviewException(parseErrorBody(response.errorBody()).error ?: "Could not load your delivery addresses.", response.code() == 401)
        return body.data?.filter { !it.id.isNullOrBlank() && it.userId == session.buyerId }
            ?.distinctBy { it.id } ?: throw RfqReviewException("Your actual address list was unavailable. Retry when connected.")
    }

    /** Award only the actual quote revision the buyer reviewed. Never permit
     * a truncated list or stale expanded card to decide a changed quote. */
    fun awardQuote(reviewed: RfqQuoteRow, accept: Boolean) {
        val snapshot = _state.value
        val rfqId = snapshot.expandedRfqId ?: return
        val quoteId = reviewed.id ?: return
        val revision = reviewed.revision ?: return
        val detail = snapshot.detail ?: return
        if (snapshot.offline || snapshot.offlineFromCache || snapshot.detailLoading || snapshot.awardInFlightQuoteId != null ||
            detail.id != rfqId || detail.quotes.firstOrNull { it.id == quoteId } != reviewed ||
            (if (accept) !reviewed.canAccept else !reviewed.canReject)) return
        _state.update { it.copy(awardInFlightQuoteId = quoteId, actionMessage = null) }
        viewModelScope.launch {
            try {
                val session = verifiedBuyer()
                val fresh = actualDetail(session, rfqId)
                val quote = fresh.quotes.firstOrNull { it.id == quoteId }
                if (quote != reviewed || (if (accept) quote?.canAccept != true else quote?.canReject != true)) {
                    _state.update { it.copy(detail = fresh, actionMessage = "The quote changed. Review its actual current terms and revision before deciding again.") }
                    refreshAfterMutation(rfqId); return@launch
                }
                ensureCurrent(session)
                val response = pinned(session).create(RfqApi::class.java).awardQuote(rfqId, quoteId,
                    RfqAwardRequest(action = if (accept) "accept" else "reject", expectedRevision = revision))
                ensureCurrent(session)
                val body = response.body()
                if (!response.isSuccessful || body?.success != true) {
                    throw RfqReviewException(parseErrorBody(response.errorBody()).error ?: body?.error
                        ?: "Could not ${if (accept) "accept" else "reject"} this quote (HTTP ${response.code()}).", response.code() == 401)
                }
                _state.update { it.copy(actionMessage = if (accept) "Quote accepted — request awarded" else "Quote rejected") }
                refreshAfterMutation(rfqId)
            } catch (ce: CancellationException) { throw ce }
            catch (e: RfqReviewException) {
                _state.update { it.copy(needsAuth = it.needsAuth || e.auth, actionMessage = e.message) }
                if (!e.auth) refreshAfterMutation(rfqId)
            } catch (_: Exception) {
                _state.update { it.copy(actionMessage = "The decision outcome is not confirmed. Refresh the actual quote before trying again.") }
                refreshAfterMutation(rfqId)
            } finally { _state.update { it.copy(awardInFlightQuoteId = null) } }
        }
    }

    /** Open a fresh order review: actual accepted offer/basket and owned
     * addresses. Never assume the default address or manufacture a SKU. */
    fun prepareConversion(rfqId: String) {
        if (rfqId.isBlank() || _state.value.convertingRfqId != null) return
        conversionJob?.cancel(); conversionSession = null
        _state.update { it.copy(conversion = RfqConversionState(rfqId), actionMessage = null) }
        conversionJob = viewModelScope.launch {
            try {
                val buyer = verifiedBuyer()
                val detail = actualDetail(buyer, rfqId)
                if (knownOrder(detail)) { converted(detail, rfqId); return@launch }
                val terms = detail.conversionTerms ?: throw RfqReviewException(detail.conversionUnavailableReason
                    ?: "This accepted request has no complete orderable offer.")
                val addresses = actualAddresses(buyer)
                ensureCurrent(buyer)
                if (_state.value.conversion?.rfqId != rfqId) return@launch
                conversionSession = buyer
                _state.update { it.copy(detail = detail, conversion = RfqConversionState(rfqId, loading = false,
                    terms = terms, addresses = addresses)) }
            } catch (ce: CancellationException) { throw ce }
            catch (e: RfqReviewException) {
                _state.update { it.copy(needsAuth = it.needsAuth || e.auth, conversion = it.conversion?.copy(loading = false, error = e.message)) }
            } catch (_: Exception) {
                _state.update { it.copy(conversion = it.conversion?.copy(loading = false, error = "Unable to review the actual quote and addresses. Retry when connected.")) }
            }
        }
    }

    fun dismissConversion() {
        if (_state.value.convertingRfqId != null) return
        conversionJob?.cancel(); conversionSession = null
        _state.update { it.copy(conversion = null) }
    }

    fun selectConversionAddress(addressId: String) {
        _state.update { state -> state.copy(conversion = state.conversion?.let { review ->
            if (review.loading || review.submitting || review.statusUnknown || review.addresses.none { it.id == addressId }) review
            else review.copy(selectedAddressId = addressId, shippingAgreedSeparately = if (review.selectedAddressId == addressId) review.shippingAgreedSeparately else false)
        }) }
    }

    fun acceptSeparateShipping(accepted: Boolean) {
        _state.update { state -> state.copy(conversion = state.conversion?.let { review ->
            if (review.loading || review.submitting || review.statusUnknown || review.selectedAddressId == null) review
            else review.copy(shippingAgreedSeparately = accepted)
        }) }
    }

    /** Confirm only the reviewed actual accepted offer and owned address.
     * The server computes all negotiated order lines and reserves stock. */
    fun convertToOrder(rfqId: String) {
        val review = _state.value.conversion ?: return
        val session = conversionSession ?: return
        if (review.rfqId != rfqId || !review.canSubmit || _state.value.convertingRfqId != null) return
        val addressId = review.selectedAddressId ?: return
        val selectedAddress = review.addresses.first { it.id == addressId }
        _state.update { it.copy(convertingRfqId = rfqId, conversion = review.copy(submitting = true, error = null), actionMessage = null) }
        conversionJob = viewModelScope.launch {
            var attempted = false
            try {
                ensureCurrent(session)
                val fresh = actualDetail(session, rfqId)
                if (knownOrder(fresh)) { converted(fresh, rfqId); return@launch }
                val terms = fresh.conversionTerms
                val addresses = actualAddresses(session)
                if (terms != review.terms || addresses.firstOrNull { it.id == addressId } != selectedAddress) {
                    _state.update { it.copy(detail = fresh, conversion = review.copy(terms = terms, addresses = addresses,
                        selectedAddressId = null, shippingAgreedSeparately = false, submitting = false,
                        error = fresh.conversionUnavailableReason ?: "The accepted quote or selected address changed. Review the current terms again.")) }
                    return@launch
                }
                ensureCurrent(session)
                attempted = true
                val response = pinned(session).create(RfqApi::class.java).convertToOrder(rfqId,
                    RfqConvertRequest(addressId, shippingAgreedSeparately = true))
                ensureCurrent(session)
                val body = response.body()
                val receipt = body?.data
                if (response.code() == 201 && body?.success == true && !receipt?.orderId.isNullOrBlank() && !receipt?.orderNumber.isNullOrBlank()) {
                    val actualAmount = receipt?.totalAmount
                    val resultMessage = if (actualAmount == review.terms?.totalAmount)
                        "Order ${receipt?.orderNumber} created — goods ${rfqMoney(actualAmount)}, unpaid; delivery agreed separately."
                    else "Order ${receipt?.orderNumber} created. Review the actual order amount in My Orders before paying; delivery agreed separately."
                    _state.update { it.copy(conversion = null, actionMessage = resultMessage) }
                    conversionSession = null
                    refreshAfterMutation(rfqId)
                    return@launch
                }
                val message = parseErrorBody(response.errorBody()).error ?: body?.error
                    ?: "Could not confirm the order (HTTP ${response.code()})."
                // Even a response lost after commit, or an already-converted
                // 409, must recover the actual link before another attempt.
                recoverConversion(session, review, message)
            } catch (ce: CancellationException) { throw ce }
            catch (e: RfqReviewException) {
                if (e.auth && (SessionManager.token() != session.token || currentCachedOrigin() != session.base.trimEnd('/'))) {
                    conversionSession = null
                    _state.update { it.copy(conversion = null, detail = null, actionMessage = e.message) }
                    clearPreviousRowsIfNeeded()
                } else if (attempted) recoverConversion(session, review, e.message)
                else _state.update { it.copy(needsAuth = it.needsAuth || e.auth, conversion = review.copy(submitting = false, shippingAgreedSeparately = false, error = e.message)) }
            } catch (_: Exception) {
                if (attempted) recoverConversion(session, review, "Order outcome not confirmed. Check the actual linked order before trying again.")
                else _state.update { it.copy(conversion = review.copy(submitting = false, shippingAgreedSeparately = false, error = "Could not refresh the actual order review. Try again when connected.")) }
            } finally {
                _state.update { it.copy(convertingRfqId = null, conversion = it.conversion?.copy(submitting = false)) }
            }
        }
    }

    private suspend fun recoverConversion(session: RfqBuyerSession, review: RfqConversionState, message: String) {
        if (SessionManager.token() != session.token || currentCachedOrigin() != session.base.trimEnd('/')) {
            conversionSession = null
            _state.update { it.copy(conversion = null, detail = null, actionMessage = "Account or marketplace changed. Reopen the original buyer's request to check any linked order.") }
            clearPreviousRowsIfNeeded()
            return
        }
        try {
            val detail = actualDetail(session, review.rfqId)
            if (knownOrder(detail)) { converted(detail, review.rfqId); return }
            val addresses = actualAddresses(session)
            _state.update { it.copy(detail = detail, conversion = review.copy(submitting = false, statusUnknown = false,
                terms = detail.conversionTerms, addresses = addresses, selectedAddressId = null, shippingAgreedSeparately = false,
                error = detail.conversionUnavailableReason ?: message)) }
        } catch (ce: CancellationException) { throw ce }
        catch (_: Exception) {
            // Unknown result blocks further writes; the next explicit action
            // can only re-read the actual RFQ and owned addresses.
            _state.update { it.copy(conversion = review.copy(submitting = false, statusUnknown = true,
                shippingAgreedSeparately = false, error = "$message Check order status before another conversion.")) }
        }
    }

    private fun knownOrder(detail: RfqDetail): Boolean = !detail.convertedOrderId.isNullOrBlank() && !detail.convertedOrderNumber.isNullOrBlank()

    private fun converted(detail: RfqDetail, rfqId: String) {
        conversionSession = null
        _state.update { it.copy(detail = detail, conversion = null, actionMessage = "Order ${detail.convertedOrderNumber} already created. View the actual order in My Orders.") }
        refreshAfterMutation(rfqId)
    }

    private fun currentCachedBuyer(): String? = SessionManager.userJson()?.let { raw ->
        runCatching { ApiClient.json.decodeFromString(UserProfileSeed.serializer(), raw) }.getOrNull()
            ?.takeIf { it.userType == "buyer" && it.id.isNotBlank() }?.id
    }

    private fun currentCachedOrigin(): String? = ServerConfig.cached(appContext)?.trimEnd('/')

    private fun clearPreviousRowsIfNeeded(): Boolean {
        val token = SessionManager.token()
        val origin = currentCachedOrigin()
        val current = listSession
        if (current != null && (token != current.token || origin != current.base.trimEnd('/'))) listSession = null
        val visible = visibleScope ?: return false
        if (token == null || rfqCredentialStamp(token) != visible.credentialStamp || origin != visible.origin ||
            currentCachedBuyer()?.let { it != visible.ownerId } == true) {
            visibleScope = null
            detailJob?.cancel()
            if (_state.value.convertingRfqId == null) { conversionJob?.cancel(); conversionSession = null }
            _state.update { it.copy(rows = emptyList(), page = 1, totalPages = 1, total = 0,
                expandedRfqId = null, detail = null, conversion = null, offline = false, offlineFromCache = false) }
            return true
        }
        return false
    }

    private suspend fun readSession(refreshOrigin: Boolean = false): RfqBuyerSession {
        val previous = listSession
        if (!refreshOrigin && previous != null && SessionManager.token() == previous.token && currentCachedOrigin() == previous.base.trimEnd('/')) return previous
        val session = verifiedBuyer()
        if (previous != null && (previous.buyerId != session.buyerId || previous.base.trimEnd('/') != session.base.trimEnd('/'))) {
            visibleScope = null
            _state.update { it.copy(rows = emptyList(), expandedRfqId = null, detail = null, page = 1, totalPages = 1, total = 0) }
        }
        listSession = session
        return session
    }

    /** Page-1 (re)load for entry/refresh/filter changes — cancels in-flight. */
    private fun startPage1Load() {
        if (SessionManager.token() == null) {
            listSession = null; visibleScope = null
            _state.value = RfqListUiState(loading = false, needsAuth = true, statusFilter = _state.value.statusFilter)
            return
        }
        moreJob?.cancel()
        fetchJob?.cancel()
        clearPreviousRowsIfNeeded()
        val hasRows = _state.value.rows.isNotEmpty()
        _state.update {
            it.copy(
                loading = !hasRows,
                refreshing = hasRows,
                loadingMore = false,
                error = null,
                offline = false,
                offlineFromCache = false,
                needsAuth = false,
            )
        }
        fetchJob = viewModelScope.launch { fetchPage(1, replace = true) }
    }

    private suspend fun fetchPage(pageNumber: Int, replace: Boolean) {
        val s = _state.value
        try {
            Log.i(TAG, "fetch buyer rfqs page=$pageNumber status=${s.statusFilter.ifBlank { "all" }}")
            val session = readSession(refreshOrigin = replace && pageNumber == 1)
            if(notice!=null) {
                val current=actualDetail(session,notice.rfqId)
                visibleScope=session.visibility()
                _state.update { it.copy(loading=false,refreshing=false,loadingMore=false,needsAuth=false,offline=false,offlineFromCache=false,
                    rows=listOf(current.noticeRow()),page=1,totalPages=1,total=1,error=null,expandedRfqId=current.id,detail=current,detailLoading=false) }
                return
            }
            val api = pinned(session).create(RfqApi::class.java)
            val response = api.list(
                page = pageNumber,
                limit = PAGE_LIMIT,
                status = s.statusFilter.takeIf(String::isNotBlank),
            )
            ensureCurrent(session)
            // Honest buyer gate: a 401 here means the session ended (the
            // shared authenticator already tried one refresh) — never
            // render rows as if they were real.
            if (response.code() == 401) {
                Log.i(TAG, "not signed in (http=401)")
                _state.value = RfqListUiState(
                    loading = false,
                    needsAuth = true,
                    statusFilter = s.statusFilter,
                )
                return
            }
            if (!response.isSuccessful) {
                val message = parseErrorBody(response.errorBody()).error
                    ?.takeIf(String::isNotBlank)
                    ?: "Could not load RFQs (HTTP ${response.code()})"
                Log.w(TAG, "rfqs error: $message")
                degrade(message)
                return
            }
            val body = response.body()
            if (body == null || !body.success) {
                degrade("Could not load RFQs")
                return
            }
            val wireRows = body.data ?: run { degrade("The actual RFQ list was unavailable."); return }
            if (wireRows.any { it.buyerId != session.buyerId }) {
                listSession = null; visibleScope = null
                _state.value = RfqListUiState(loading = false, error = "The returned requests did not belong to the verified buyer account.", statusFilter = s.statusFilter)
                return
            }
            val incoming = body.toRfqRows()
            val pagination = body.pagination
            val merged = if (replace) incoming else {
                // Keyed dedup — a duplicate page (retry after a timeout that
                // actually landed) can never double-render an RFQ card.
                val seen = _state.value.rows.mapTo(HashSet()) { it.key }
                _state.value.rows + incoming.filter { seen.add(it.key) }
            }
            visibleScope = session.visibility()
            _state.value = _state.value.copy(
                loading = false,
                refreshing = false,
                loadingMore = false,
                rows = merged,
                page = pagination?.page ?: pageNumber,
                totalPages = pagination?.totalPages?.takeIf { it > 0 } ?: _state.value.totalPages,
                total = pagination?.total ?: _state.value.total,
                error = null,
                offline = false,
                offlineFromCache = false,
                needsAuth = false,
            )
            // Saved actual rows are bound to the verified buyer and origin;
            // preserve a successful empty page too, never resurrect old data.
            if (replace) persistCache(body, pageNumber, session)
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: RfqReviewException) {
            clearPreviousRowsIfNeeded()
            if (e.auth) _state.value = RfqListUiState(loading = false, needsAuth = true, statusFilter = s.statusFilter)
            else degrade(e.message)
        } catch (e: Exception) {
            Log.w(TAG, "rfqs fetch failed: ${e.message}")
            degrade("Network error while loading your RFQs. Check your connection and retry.")
        }
    }

    /**
     * GET api/rfq/{id} for the expanded card. During a fresh fetch, disable
     * quote decisions; on failure only the list projection remains.
     */
    private fun fetchDetail(rfqId: String, silent: Boolean = false) {
        detailJob?.cancel()
        _state.update { it.copy(detailLoading = true, detail = if (silent) it.detail else null) }
        detailJob = viewModelScope.launch {
            try {
                Log.i(TAG, "fetch rfq detail …${rfqId.takeLast(6)}")
                val session = readSession()
                val detail = actualDetail(session, rfqId)
                // Only the expanded card's detail may land (a stale response
                // for an earlier expansion must not overwrite the current one).
                if (_state.value.expandedRfqId == rfqId) {
                    _state.update { it.copy(detailLoading = false, detail = detail) }
                } else {
                    _state.update { it.copy(detailLoading = false) }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: RfqReviewException) {
                if (e.auth) {
                    clearPreviousRowsIfNeeded()
                    _state.update { it.copy(detailLoading = false, detail = null, needsAuth = true, actionMessage = e.message) }
                } else _state.update { it.copy(detailLoading = false, detail = null, actionMessage = e.message) }
            } catch (e: Exception) {
                Log.w(TAG, "detail fetch failed: ${e.message}")
                _state.update { it.copy(detailLoading = false, detail = null, actionMessage = "Network error while loading the RFQ details.") }
            }
        }
    }

    /**
     * Server-confirmed mutation aftermath: re-pull the open detail AND the
     * visible list page (never optimistic). A list row that left the current
     * page (e.g. an accepted RFQ left the "open" filter) falls back to page 1.
     */
    private fun refreshAfterMutation(rfqId: String) {
        moreJob?.cancel()
        fetchJob?.cancel()
        fetchJob = viewModelScope.launch {
            val page = _state.value.page
            fetchPage(pageNumber = page, replace = true)
            if (_state.value.rows.isEmpty() && page > 1) fetchPage(pageNumber = 1, replace = true)
        }
        detailJob?.cancel()
        if (_state.value.expandedRfqId == rfqId) fetchDetail(rfqId, silent = true)
    }

    /**
     * Failure path: keep renderable data (banner state) — in-memory rows
     * first, then the saved cache; with neither, the first-launch offline
     * state. Rows are mapped on the MAIN thread after the IO cache read
     * (the date/amount formatters are main-thread JVM helpers).
     */
    private suspend fun degrade(message: String) {
        if(notice!=null) {
            visibleScope=null
            _state.update { it.copy(loading=false,refreshing=false,loadingMore=false,offline=false,offlineFromCache=false,
                rows=emptyList(),detail=null,expandedRfqId=null,error=message) };return
        }
        clearPreviousRowsIfNeeded()
        if (_state.value.rows.isNotEmpty() && visibleScope != null) {
            _state.update {
                it.copy(loading = false, refreshing = false, loadingMore = false, offline = true, error = null)
            }
            return
        }
        val token = SessionManager.token()
        val owner = listSession?.takeIf { it.token == token }?.buyerId ?: currentCachedBuyer()
        val origin = currentCachedOrigin()
        val cached = withContext(Dispatchers.IO) { RfqListCacheStore.read(appContext) }
        if (token != null && token == SessionManager.token() && owner != null && origin != null && origin == currentCachedOrigin() &&
            cached != null && cached.ownerId == owner && cached.origin == origin && cached.credentialStamp == rfqCredentialStamp(token) &&
            cached.statusFilter == _state.value.statusFilter && cached.rows.all { it.buyerId == owner }) {
            visibleScope = RfqListVisibility(owner, origin, rfqCredentialStamp(token))
            _state.update {
                it.copy(
                    loading = false,
                    refreshing = false,
                    loadingMore = false,
                    rows = cached.rows.map { row -> row.toRfqRow() },
                    page = cached.page,
                    totalPages = cached.totalPages,
                    total = cached.total,
                    offlineFromCache = true,
                )
            }
        } else {
            _state.update { it.copy(loading = false, refreshing = false, loadingMore = false, error = message) }
        }
    }

    /** Persist the page's wire DTOs — the offline render matches the online one. */
    private fun persistCache(envelope: ApiEnvelope<List<RfqRowDto>>, page: Int, session: RfqBuyerSession) {
        val payload = CachedRfqListPage(
            rows = envelope.data.orEmpty(),
            page = page,
            totalPages = envelope.pagination?.totalPages?.takeIf { it > 0 } ?: 1,
            total = envelope.pagination?.total ?: envelope.data.orEmpty().size,
            statusFilter = _state.value.statusFilter,
            ownerId = session.buyerId,
            origin = session.base.trimEnd('/'),
            credentialStamp = rfqCredentialStamp(session.token),
        )
        viewModelScope.launch(Dispatchers.IO) {
            if (SessionManager.token() == session.token && currentCachedOrigin() == session.base.trimEnd('/'))
                RfqListCacheStore.write(appContext, payload)
        }
    }

    private companion object {
        const val TAG = "ZylodRfq"
        /** Server clamps limit to ≤ 50; 20 matches the admin surfaces' page size. */
        const val PAGE_LIMIT = 20
    }
}

/** @Serializable page snapshot (dc74841 rule: every persisted type + nested type serializable). */
@Serializable
private data class CachedRfqListPage(
    val rows: List<RfqRowDto> = emptyList(),
    val page: Int = 1,
    val totalPages: Int = 1,
    val total: Int = 0,
    /** t279 — the chip that fetched these rows ("" = all); restore only on a match. */
    val statusFilter: String = "",
    val ownerId: String? = null,
    val origin: String? = null,
    val credentialStamp: String? = null,
)

/**
 * On-device saved buyer RFQs — the SAME prefs file the rest of the native
 * shell uses (zylod_config), under the owner-fixed key
 * "native_rfq_list_cache_v2". Payload = the last successful scoped page
 * (wire DTOs + its pagination ints), so the offline render is consistent
 * with the online one.
 */
private object RfqListCacheStore {
    private const val TAG = "ZylodRfq"
    private const val PREFS = "zylod_config"
    const val KEY = "native_rfq_list_cache_v2"
    private val cacheJson = Json(ApiClient.json) { explicitNulls = true }

    fun read(context: Context): CachedRfqListPage? = runCatching {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY, null) ?: return null
        cacheJson.decodeFromString(CachedRfqListPage.serializer(), raw)
    }.onFailure { Log.w(TAG, "rfq list cache read failed: ${it.message}") }.getOrNull()

    fun write(context: Context, page: CachedRfqListPage) {
        runCatching {
            val raw = cacheJson.encodeToString(CachedRfqListPage.serializer(), page)
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY, raw)
                .apply()
        }.onFailure { Log.w(TAG, "rfq list cache write failed: ${it.message}") }
    }
}
