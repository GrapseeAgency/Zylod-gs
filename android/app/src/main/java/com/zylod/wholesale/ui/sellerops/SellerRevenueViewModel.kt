package com.zylod.wholesale.ui.sellerops

import android.content.Context
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.SellerOpsApi
import com.zylod.wholesale.data.api.SellerOpsRevenueDay
import com.zylod.wholesale.data.api.SellerOpsRevenueEnvelope
import com.zylod.wholesale.data.api.SellerOpsRevenueLedgerRow
import com.zylod.wholesale.data.api.SellerOpsRevenueSummary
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
 * t266 — Seller Revenue VM (pageId "seller-revenue"): GET api/supplier/
 * revenue (revenue/route.ts, requireUserType(['supplier','admin']),
 * 401-first) — the REAL revenue ledger: orderItem rows on the supplier's
 * products whose parent subOrder is not cancelled/returned, the derived
 * daily series, and the summary whose fee/payout numbers arrive as honest
 * nulls on the wire (no real fee ledger exists yet).
 *
 *  - NO query params on this route (verified in the handler) — no chip row.
 *  - NOT-SELLER: 401 signed-out AND 403 no-supplier-profile → honest gate.
 *  - OFFLINE: in-memory ledger first, then the saved cache
 *    ("zylod_config"/"native_seller_ops_seller-revenue_cache", written ONLY
 *    after a successful non-empty pull).
 *  - t216 silent refresh never blanks visible data behind a spinner.
 */
data class SellerRevenueUiState(
    val loading: Boolean = true,
    /** A silent re-pull with rows already on screen (no spinner swap). */
    val refreshing: Boolean = false,
    val ledger: List<SellerOpsRevenueLedgerRow> = emptyList(),
    val dailySeries: List<SellerOpsRevenueDay> = emptyList(),
    val summary: SellerOpsRevenueSummary? = null,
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

class SellerRevenueViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(SellerRevenueUiState())
    val state: StateFlow<SellerRevenueUiState> = _state.asStateFlow()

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
        if (owner==null) { _state.value=SellerRevenueUiState(loading=false,notSeller=true);return }
        fetchJob?.cancel()
        val hasRows = _state.value.ledger.isNotEmpty()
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
            Log.i(TAG, "fetch seller revenue")
            val base = ServerConfig.resolve(appContext)
            val currentScope=sellerArchiveScope(base,owner)
            if (scope!=null && scope!=currentScope) {
                _state.value=SellerRevenueUiState()
                scope=currentScope
                if(page!=1) { fetch(1,owner);return }
            }
            scope=currentScope
            val api: SellerOpsApi = ApiClient.sellerOpsApi(base)
            val response = api.revenue(page,50)
            if (sellerArchiveOwner()!=owner) { _state.value=SellerRevenueUiState(loading=false,notSeller=true);return }
            // Honest seller gate: signed-out callers are 401; sessions
            // without a supplier profile are 403 (SUPPLIER_PROFILE_REQUIRED).
            if (response.code() == 401 || response.code() == 403) {
                Log.i(TAG, "not a seller session (http=${response.code()})")
                _state.value = SellerRevenueUiState(loading = false, notSeller = true)
                return
            }
            if (!response.isSuccessful) {
                val message = parseErrorBody(response.errorBody()).error
                    ?.takeIf(String::isNotBlank)
                    ?: "Could not load revenue (HTTP ${response.code()})"
                Log.w(TAG, "revenue error: $message")
                degrade(message,page,owner)
                return
            }
            val body: SellerOpsRevenueEnvelope? = response.body()
            if (body == null || !body.success || body.data==null) {
                degrade("Could not load revenue",page,owner)
                return
            }
            val ledger = body.data?.ledger.orEmpty()
            val paging=body.data.pagination
            if ((paging!=null && paging.page!=page) || (page>1 && (paging==null || ledger.isEmpty() && paging.hasMore))) {
                degrade("The archive changed. Refresh before loading more.",page,owner);return
            }
            val ids=ledger.map { it.id }
            if (paging!=null && (ids.any { it.isNullOrBlank() } || ids.toSet().size!=ids.size ||
                (page>1 && (paging.total!=_state.value.archiveTotal || _state.value.ledger.any { it.id in ids })))) {
                _state.update {it.copy(loading=false,refreshing=false,nextPage=null,pageMessage="The archive changed. Refresh before loading more.")};return
            }
            val merged=if(page==1) ledger else _state.value.ledger+ledger
            _state.value = _state.value.copy(
                archiveTotal=paging?.total,
                nextPage=paging?.nextAfter(page),
                pageMessage=null,
                loading = false,
                refreshing = false,
                ledger = merged,
                dailySeries = body.data?.dailySeries.orEmpty(),
                summary = body.data?.summary,
                error = null,
                offline = false,
                offlineFromCache = false,
                notSeller = false,
            )
            // Save cache ONLY on success with non-empty rows (wire DTOs —
            // the offline render maps through the same objects).
            if (page==1) {
                persistCache(ledger, body.data?.dailySeries.orEmpty(), body.data?.summary)
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            Log.w(TAG, "revenue fetch failed: ${e.message}")
            degrade("Network error while loading revenue. Check your connection and retry.",page,owner)
        }
    }

    /**
     * Failure path: keep renderable data (banner state) — in-memory rows
     * first, then the saved cache; with neither, the first-launch offline
     * state. Rows are mapped on the MAIN thread after the IO cache read.
     */
    private suspend fun degrade(message: String, page: Int, owner: String) {
        if(sellerArchiveOwner()!=owner) { _state.value=SellerRevenueUiState(loading=false,notSeller=true);return }
        if(page>1) { _state.update { it.copy(loading=false,refreshing=false,pageMessage=message) };return }
        val key=scope
        if (_state.value.ledger.isNotEmpty()) {
            _state.update {
                it.copy(loading = false, refreshing = false, offline = true, error = null)
            }
            return
        }
        val cached = withContext(Dispatchers.IO) { key?.let { SellerRevenueCacheStore.read(appContext,it) } }
        if (cached != null && cached.ledger.isNotEmpty()) {
            _state.value = SellerRevenueUiState(
                loading = false,
                ledger = cached.ledger,
                dailySeries = cached.dailySeries,
                summary = cached.summary,
                offlineFromCache = true,
            )
        } else {
            _state.update { it.copy(loading = false, refreshing = false, error = message) }
        }
    }

    /** Persist the wire DTOs — the offline render matches the online one. */
    private fun persistCache(
        ledger: List<SellerOpsRevenueLedgerRow>,
        dailySeries: List<SellerOpsRevenueDay>,
        summary: SellerOpsRevenueSummary?,
    ) {
        val payload = CachedSellerRevenuePage(ledger = ledger, dailySeries = dailySeries, summary = summary)
        val key=scope ?: return
        viewModelScope.launch(Dispatchers.IO) {
            SellerRevenueCacheStore.write(appContext, key, payload)
        }
    }

    private companion object {
        const val TAG = "ZylodSellerOps"
    }
}

/** @Serializable page snapshot (dc74841 rule: every persisted type serializable). */
@Serializable
private data class CachedSellerRevenuePage(
    val ledger: List<SellerOpsRevenueLedgerRow> = emptyList(),
    val dailySeries: List<SellerOpsRevenueDay> = emptyList(),
    val summary: SellerOpsRevenueSummary? = null,
)

/**
 * On-device saved revenue — the SAME prefs file the rest of the native
 * shell uses (zylod_config), under the owner-fixed key
 * "native_seller_ops_seller-revenue_cache".
 */
private object SellerRevenueCacheStore {
    private const val TAG = "ZylodSellerOps"
    private const val PREFS = "zylod_config"
    const val KEY = "native_seller_ops_seller-revenue_cache"

    fun read(context: Context, scope: String): CachedSellerRevenuePage? = runCatching {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY+"|"+scope, null) ?: return null
        ApiClient.json.decodeFromString(CachedSellerRevenuePage.serializer(), raw)
    }.onFailure { Log.w(TAG, "revenue cache read failed: ${it.message}") }.getOrNull()

    fun write(context: Context, scope: String, page: CachedSellerRevenuePage) {
        runCatching {
            val raw = ApiClient.json.encodeToString(CachedSellerRevenuePage.serializer(), page)
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY+"|"+scope, raw)
                .apply()
        }.onFailure { Log.w(TAG, "revenue cache write failed: ${it.message}") }
    }
}
