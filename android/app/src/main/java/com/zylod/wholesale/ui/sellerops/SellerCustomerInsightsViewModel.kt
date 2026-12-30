package com.zylod.wholesale.ui.sellerops

import android.content.Context
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.SellerOpsApi
import com.zylod.wholesale.data.api.SellerOpsCustomerRow
import com.zylod.wholesale.data.api.SellerOpsCustomersEnvelope
import com.zylod.wholesale.data.api.SellerOpsCustomersSummary
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.parseErrorBody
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

/**
 * t266 — Seller Customer Insights VM (pageId "seller-customer-insights"):
 * GET api/supplier/customers (customers/route.ts, requireUserType
 * (['supplier','admin']), 401-first) — REAL buyer aggregates over the
 * supplier's own subOrders (non-cancelled/non-returned), top 100 by spend,
 * with the route's honest summary (avgOrdersPerCustomer null when there is
 * nobody yet — no invented loyalty scores).
 *
 *  - NO query params on this route (verified in the handler) — no chip row.
 *  - NOT-SELLER: 401 signed-out AND 403 no-supplier-profile → honest gate.
 *  - OFFLINE: in-memory rows first, then the saved cache
 *    ("zylod_config"/"native_seller_ops_seller-customer-insights_cache",
 *    written ONLY after a successful non-empty pull).
 *  - t216 silent refresh never blanks visible data behind a spinner.
 */
data class SellerCustomerInsightsUiState(
    val loading: Boolean = true,
    /** A silent re-pull with rows already on screen (no spinner swap). */
    val refreshing: Boolean = false,
    val rows: List<SellerOpsCustomerRow> = emptyList(),
    /** Derived from the rows server-side — rendered as-is. */
    val summary: SellerOpsCustomersSummary? = null,
    /** Set only when nothing is renderable (no network AND no saved rows). */
    val error: String? = null,
    /** The visible rows are the last LIVE fetch, connection lost since. */
    val offline: Boolean = false,
    /** The visible rows came from the saved disk cache (first load offline). */
    val offlineFromCache: Boolean = false,
    /** 401/403: signed-out or account without a supplier profile. */
    val notSeller: Boolean = false,
    val archiveTotal: Int? = null,
    val nextPage: Int? = null,
    val pageMessage: String? = null,
)

class SellerCustomerInsightsViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(SellerCustomerInsightsUiState())
    val state: StateFlow<SellerCustomerInsightsUiState> = _state.asStateFlow()

    private var fetchJob: Job? = null
    private var scope: String? = null

    /** Entry pull / retry — called on EVERY entry (the VM survives back stack). */
    fun refresh() {
        if (fetchJob?.isActive == true) return
        startLoad()
    }

    fun retry() = refresh()
    fun nextPage() {
        val page=_state.value.nextPage ?: return
        if (fetchJob?.isActive == true) return
        startLoad(page)
    }

    private fun startLoad(page: Int = 1) {
        val owner=sellerArchiveOwner()
        if (owner==null) { _state.value=SellerCustomerInsightsUiState(loading=false,notSeller=true);return }
        fetchJob?.cancel()
        val hasRows = _state.value.rows.isNotEmpty()
        _state.update {
            it.copy(
                loading = !hasRows,
                refreshing = hasRows,
                error = null,
                pageMessage = null,
                offline = false,
                offlineFromCache = false,
                notSeller = false,
            )
        }
        fetchJob = viewModelScope.launch { fetch(page,owner) }
    }

    private suspend fun fetch(page: Int, owner: String) {
        try {
            Log.i(TAG, "fetch seller customers")
            val base = ServerConfig.resolve(appContext)
            val currentScope=sellerArchiveScope(base,owner)
            if (scope!=null && scope!=currentScope) {
                _state.value=SellerCustomerInsightsUiState()
                scope=currentScope
                if(page!=1) { fetch(1,owner);return }
            }
            scope=currentScope
            val api: SellerOpsApi = ApiClient.sellerOpsApi(base)
            val response = api.customers(page,50)
            if (sellerArchiveOwner()!=owner) { _state.value=SellerCustomerInsightsUiState(loading=false,notSeller=true);return }
            // Honest seller gate: signed-out callers are 401; sessions
            // without a supplier profile are 403 (SUPPLIER_PROFILE_REQUIRED).
            if (response.code() == 401 || response.code() == 403) {
                Log.i(TAG, "not a seller session (http=${response.code()})")
                _state.value = SellerCustomerInsightsUiState(loading = false, notSeller = true)
                return
            }
            if (!response.isSuccessful) {
                val message = parseErrorBody(response.errorBody()).error
                    ?.takeIf(String::isNotBlank)
                    ?: "Could not load customers (HTTP ${response.code()})"
                Log.w(TAG, "customers error: $message")
                degrade(message,page,owner)
                return
            }
            val body: SellerOpsCustomersEnvelope? = response.body()
            if (body == null || !body.success || body.data==null) {
                degrade("Could not load customers",page,owner)
                return
            }
            val incoming = body.data?.customers.orEmpty()
            val paging=body.data.pagination
            if ((paging!=null && paging.page!=page) || (page>1 && (paging==null || incoming.isEmpty() && paging.hasMore))) {
                degrade("The archive changed. Refresh before loading more.",page,owner);return
            }
            val ids=incoming.map { it.buyerId }
            if (paging!=null && (ids.any { it.isNullOrBlank() } || ids.toSet().size!=ids.size ||
                (page>1 && (paging.total!=_state.value.archiveTotal || _state.value.rows.any { it.buyerId in ids })))) {
                _state.update {it.copy(loading=false,refreshing=false,nextPage=null,pageMessage="The archive changed. Refresh before loading more.")};return
            }
            val merged=if(page==1) incoming else _state.value.rows+incoming
            _state.value = _state.value.copy(
                archiveTotal=paging?.total,
                nextPage=paging?.nextAfter(page),
                pageMessage=null,
                loading = false,
                refreshing = false,
                rows = merged,
                summary = body.data?.summary,
                error = null,
                offline = false,
                offlineFromCache = false,
                notSeller = false,
            )
            // Save cache ONLY on success with non-empty rows (wire DTOs —
            // the offline render maps through the same objects).
            if (page==1) {
                persistCache(incoming, body.data?.summary)
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            Log.w(TAG, "customers fetch failed: ${e.message}")
            degrade("Network error while loading customers. Check your connection and retry.",page,owner)
        }
    }

    /**
     * Failure path: keep renderable data (banner state) — in-memory rows
     * first, then the saved cache; with neither, the first-launch offline
     * state. Rows are mapped on the MAIN thread after the IO cache read.
     */
    private suspend fun degrade(message: String, page: Int, owner: String) {
        if(sellerArchiveOwner()!=owner) { _state.value=SellerCustomerInsightsUiState(loading=false,notSeller=true);return }
        if(page>1) { _state.update { it.copy(loading=false,refreshing=false,pageMessage=message) };return }
        val key=scope
        if (_state.value.rows.isNotEmpty()) {
            _state.update {
                it.copy(loading = false, refreshing = false, offline = true, error = null)
            }
            return
        }
        val cached = withContext(Dispatchers.IO) { key?.let { SellerCustomersCacheStore.read(appContext,it) } }
        if (cached != null && cached.rows.isNotEmpty()) {
            _state.value = SellerCustomerInsightsUiState(
                loading = false,
                rows = cached.rows,
                summary = cached.summary,
                offlineFromCache = true,
            )
        } else {
            _state.update { it.copy(loading = false, refreshing = false, error = message) }
        }
    }

    /** Persist the wire DTOs — the offline render matches the online one. */
    private fun persistCache(rows: List<SellerOpsCustomerRow>, summary: SellerOpsCustomersSummary?) {
        val payload = CachedSellerCustomersPage(rows = rows, summary = summary)
        val key=scope ?: return
        viewModelScope.launch(Dispatchers.IO) {
            SellerCustomersCacheStore.write(appContext, key, payload)
        }
    }

    private companion object {
        const val TAG = "ZylodSellerOps"
    }
}

/** @Serializable page snapshot (dc74841 rule: every persisted type serializable). */
@Serializable
private data class CachedSellerCustomersPage(
    val rows: List<SellerOpsCustomerRow> = emptyList(),
    val summary: SellerOpsCustomersSummary? = null,
)

/**
 * On-device saved customers — the SAME prefs file the rest of the native
 * shell uses (zylod_config), under the owner-fixed key
 * "native_seller_ops_seller-customer-insights_cache".
 */
private object SellerCustomersCacheStore {
    private const val TAG = "ZylodSellerOps"
    private const val PREFS = "zylod_config"
    const val KEY = "native_seller_ops_seller-customer-insights_cache"

    fun read(context: Context, scope: String): CachedSellerCustomersPage? = runCatching {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY+"|"+scope, null) ?: return null
        ApiClient.json.decodeFromString(CachedSellerCustomersPage.serializer(), raw)
    }.onFailure { Log.w(TAG, "customers cache read failed: ${it.message}") }.getOrNull()

    fun write(context: Context, scope: String, page: CachedSellerCustomersPage) {
        runCatching {
            val raw = ApiClient.json.encodeToString(CachedSellerCustomersPage.serializer(), page)
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY+"|"+scope, raw)
                .apply()
        }.onFailure { Log.w(TAG, "customers cache write failed: ${it.message}") }
    }
}
