package com.zylod.wholesale.ui.home

import android.content.Context
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ApiEnvelope
import com.zylod.wholesale.data.api.BannerDto
import com.zylod.wholesale.data.api.BannersData
import com.zylod.wholesale.data.api.CategoryDto
import com.zylod.wholesale.data.api.DealsData
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.SearchSuggestionsApi
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.StatsDto
import com.zylod.wholesale.data.api.ZylodApi
import com.zylod.wholesale.data.api.WishlistAddRequest
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.notifications.NotificationsApi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

/**
 * t233 — the NATIVE Home ViewModel (owner directive: every SPA page becomes
 * a Kotlin screen; the home tab root is the first one).
 *
 * Sections (one parallel burst, one shared memoized OkHttp/Retrofit client):
 *  - banners   GET api/banners?position=home_top (REAL banners table, public);
 *  - stats     product + supplier totals (count probes);
 *  - deals     GET api/deals?type=flash&limit=8;
 *  - categories GET api/categories (top level, 12);
 *  - featured  GET api/products?page=N — INFINITE APPEND driven by the
 *              screen's snapshotFlow (same contract as DealsScreen).
 *
 * OFFLINE (DealsViewModel degrade convention): on failure renderable data
 * survives — in-memory first, then the device-saved [HomeSnapshot] under
 * prefs "zylod_config"/"native_home_cache" — and the state flips `offline`
 * so the screen shows its saved banner. Nothing renderable at all → honest
 * error + Retry. Never a white screen.
 *
 * t297 — FRONT-DOOR PARITY additions: the home search bar's LIVE TYPEAHEAD
 * (GET api/search/suggestions?q=&limit=8, 300 ms debounce — the exact
 * endpoint + cadence mobile-search-bar.tsx:79-141 runs) mapped into
 * [HomeSuggestion] rows in the web's own display order (fallback terms →
 * products → categories → suppliers, capped at 12), and the signed-in
 * buyer's REAL unread-notification count riding the same first-page
 * fan-out (GET api/notifications unreadCount; guests skip the call — the
 * bell renders plain). A stale typeahead answer (one whose query no longer
 * matches the field text) is discarded, never rendered.
 */
data class HomeUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val banners: List<BannerDto> = emptyList(),
    val categories: List<CategoryDto> = emptyList(),
    val deals: List<ProductDto> = emptyList(),
    val dealsRaw: List<com.zylod.wholesale.data.api.DealDto> = emptyList(),
    val products: List<ProductDto> = emptyList(),
    val stats: StatsDto? = null,
    val loadingMore: Boolean = false,
    val canLoadMore: Boolean = false,
    /** Visible rows are SAVED data, not a live fetch. */
    val offline: Boolean = false,
    // t297 — front-door parity state.
    val searchQuery: String = "",
    val suggestions: List<HomeSuggestion> = emptyList(),
    val suggestionsLoading: Boolean = false,
    val unreadNotifications: Int = 0,
    val deliveryLocation: String? = null,
    val wishedIds: Set<String> = emptySet(),
    val wishesReady: Boolean = false,
    val savingIds: Set<String> = emptySet(),
    val feedback: String? = null,
)

@Serializable
private data class HomeSnapshot(
    val banners: List<BannerDto> = emptyList(),
    val categories: List<CategoryDto> = emptyList(),
    val dealsRaw: List<com.zylod.wholesale.data.api.DealDto> = emptyList(),
    val products: List<ProductDto> = emptyList(),
    val stats: StatsDto? = null,
)

class HomeViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(HomeUiState())
    val state: StateFlow<HomeUiState> = _state.asStateFlow()

    private var api: ZylodApi? = null
    private var suggestionsApi: SearchSuggestionsApi? = null
    private var page = 0
    private var totalPages = 1

    private var refreshJob: kotlinx.coroutines.Job? = null
    private var paginationJob: kotlinx.coroutines.Job? = null
    private var suggestionsJob: kotlinx.coroutines.Job? = null
    private var accountJob: kotlinx.coroutines.Job? = null
    private var accountGeneration = 0

    /** Entry pull / retry. Silent refresh when data is already on screen.
     *  t279 — the fetch job is tracked: rotation re-entry (LaunchedEffect
     *  fires again while the first 6-call fan-out is still in flight) used to
     *  spawn a SECOND full fan-out; one job, relaunch cancels it. */
    fun refresh() {
        val hasData = _state.value.products.isNotEmpty() || _state.value.categories.isNotEmpty()
        _state.update { it.copy(loading = !hasData, loadingMore = false, error = null, canLoadMore = false) }
        paginationJob?.cancel()
        refreshJob?.cancel()
        refreshJob = viewModelScope.launch { fetchFirstPage() }
        refreshAccount()
    }

    /** Account-only data is never written to the public/offline catalog cache. */
    private fun refreshAccount() {
        val generation = ++accountGeneration
        accountJob?.cancel()
        _state.update { it.copy(deliveryLocation = null, wishedIds = emptySet(), wishesReady = false, savingIds = emptySet()) }
        if (SessionManager.token() == null) return
        accountJob = viewModelScope.launch {
            val base = safeCall { ServerConfig.resolve(appContext) } ?: return@launch
            coroutineScope {
                val address = async {
                    safeCall { ApiClient.addressesApi(base).list() }?.body()
                        ?.takeIf { it.success }?.data.orEmpty().firstOrNull { it.isDefault }
                        ?.let { row ->
                            listOfNotNull(
                                row.city?.takeIf(String::isNotBlank) ?: row.district?.takeIf(String::isNotBlank),
                                row.country?.takeIf(String::isNotBlank),
                            ).distinct().joinToString(", ").takeIf(String::isNotBlank)
                        }
                }
                val wishes = async { safeCall { fetchWishes(base) } }
                val location = address.await()
                if (generation == accountGeneration && SessionManager.token() != null) {
                    _state.update { it.copy(deliveryLocation = location) }
                }
                val ids = wishes.await()
                if (generation == accountGeneration && SessionManager.token() != null) {
                    _state.update { it.copy(wishedIds = ids.orEmpty(), wishesReady = ids != null) }
                }
            }
        }
    }

    /** The API is cursor-paginated: a first-page-only set gives false empty hearts. */
    private suspend fun fetchWishes(base: String): Set<String>? {
        val client = ApiClient.wishlistApi(base)
        val ids = mutableSetOf<String>()
        var cursor: String? = null
        val seen = mutableSetOf<String>()
        repeat(100) {
            val response = client.list(limit = 50, cursor = cursor)
            val body = response.body()?.takeIf { response.isSuccessful && it.success } ?: return null
            ids += body.data.mapNotNull { it.productId ?: it.product?.id }
            if (body.meta?.hasMore != true) return ids
            cursor = body.meta?.nextCursor?.takeIf { it.isNotBlank() && seen.add(it) } ?: return null
        }
        return null
    }

    fun toggleWishlist(productId: String) {
        val snapshot = _state.value
        if (SessionManager.token() == null || productId in snapshot.savingIds) return
        if (!snapshot.wishesReady) {
            _state.update { it.copy(feedback = "Wishlist is not available yet. Try again shortly.") }
            if (accountJob?.isActive != true) refreshAccount()
            return
        }
        val generation = accountGeneration
        val had = productId in snapshot.wishedIds
        _state.update { it.copy(savingIds = it.savingIds + productId) }
        viewModelScope.launch {
            val response = safeCall {
                val client = ApiClient.wishlistApi(ServerConfig.resolve(appContext))
                if (had) client.remove(productId) else client.add(WishlistAddRequest(productId))
            }
            if (generation != accountGeneration || SessionManager.token() == null) return@launch
            val ok = response?.isSuccessful == true && response.body()?.success == true
            _state.update {
                it.copy(
                    savingIds = it.savingIds - productId,
                    wishedIds = if (!ok) it.wishedIds else if (had) it.wishedIds - productId else it.wishedIds + productId,
                    feedback = if (ok) null else "Could not update your wishlist. Please retry.",
                )
            }
        }
    }

    fun dismissFeedback() { _state.update { it.copy(feedback = null) } }

    /** Auto-append (guarded: one fetch in flight, in-range pages only). */
    fun loadMore() {
        val s = _state.value
        if (s.loading || s.loadingMore || s.error != null || !s.canLoadMore) return
        if (page == 0 || page >= totalPages) return
        _state.update { it.copy(loadingMore = true) }
        paginationJob = viewModelScope.launch { fetchPage(page + 1, replace = false) }
    }

    /**
     * t297 — the home search bar's LIVE TYPEAHEAD. 300 ms debounce (the
     * web's own cadence), prior job canceled on every keystroke, stale
     * answers discarded. Blank input clears instantly — no fetch, no
     * fabricated rows.
     */
    fun onHomeSearchQueryChange(query: String) {
        _state.update { it.copy(searchQuery = query, suggestions = emptyList(), suggestionsLoading = false) }
        suggestionsJob?.cancel()
        if (query.isBlank()) {
            _state.update { it.copy(suggestions = emptyList(), suggestionsLoading = false) }
            return
        }
        suggestionsJob = viewModelScope.launch {
            delay(300)
            fetchSuggestions(query.trim())
        }
    }

    private suspend fun fetchSuggestions(query: String) {
        _state.update { it.copy(suggestionsLoading = true) }
        try {
            val baseUrl = ServerConfig.resolve(appContext)
            val client = suggestionsApi
                ?: ApiClient.searchSuggestionsApi(baseUrl).also { suggestionsApi = it }
            val response = client.suggestions(query, limit = 8)
            val data = response.body()?.takeIf { it.success }?.data
            if (data == null) {
                _state.update { it.copy(suggestionsLoading = false) }
                return
            }
            // The web's display order (mobile-search-bar.tsx:84-121):
            // fallback terms → products → categories → suppliers, capped.
            val mapped = buildList {
                data.fallbackSuggestions.filter { it.isNotBlank() }.forEach { add(HomeSuggestion.Term(it)) }
                data.products.forEach { p ->
                    val id = p.effectiveId ?: return@forEach
                    val name = p.effectiveName ?: return@forEach
                    add(HomeSuggestion.Product(id, name, p.basePrice, p.thumbnailUrl, p.category?.name))
                }
                data.categories.forEach { c ->
                    val id = c.effectiveId ?: return@forEach
                    val name = c.effectiveName ?: return@forEach
                    add(HomeSuggestion.Category(id, name, c.slug))
                }
                data.suppliers.forEach { s ->
                    val id = s.effectiveId ?: return@forEach
                    val name = s.effectiveName ?: return@forEach
                    add(HomeSuggestion.Supplier(id, name, s.ratingAvg))
                }
            }.take(12)
            // Stale-answer guard: a slower earlier answer must never paint
            // over the rows the LATEST field text asked for.
            if (_state.value.searchQuery.trim() != query) return
            _state.update { it.copy(suggestions = mapped, suggestionsLoading = false) }
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            Log.w(TAG, "home suggestions failed: ${e.message}")
            _state.update { it.copy(suggestionsLoading = false) }
        }
    }

    private suspend fun <T> safeCall(block: suspend () -> T): T? =
        try {
            block()
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            Log.w(TAG, "home section call failed: ${e.message}")
            null
        }

    private suspend fun fetchFirstPage() {
        try {
            val baseUrl = ServerConfig.resolve(appContext)
            val client = api ?: ApiClient.create(baseUrl, appContext).also { api = it }

            // Render the essential catalog independently of optional promos,
            // notification metadata and account lookups. A failed optional
            // section may be absent, never block browsing of actual products.
            coroutineScope {
                val b = async { safeCall { client.banners() } }
                val c = async { safeCall { client.categories() } }
                val d = async { safeCall { client.flashDeals() } }
                val p = async { safeCall { client.products(page = 1) } }
                val notif = if (SessionManager.token() != null) async {
                    safeCall { ApiClient.retrofit(baseUrl).create(NotificationsApi::class.java).notifications(limit = 1) }
                } else null
                val categories = c.await()?.takeIf { it.success }
                val products = p.await()?.takeIf { it.success }
                if (categories == null && products == null) {
                    degrade("Can't reach Zylod servers. Check your connection and retry.")
                    return@coroutineScope
                }
                products?.pagination?.let { page = it.page; totalPages = it.totalPages }
                val previous = _state.value
                val freshProducts = products?.data?.filter { it.id.isNotBlank() }?.distinctBy { it.id } ?: previous.products
                val freshCategories = categories?.data?.filter { it.id.isNotBlank() }?.distinctBy { it.id }?.take(12) ?: previous.categories
                _state.update { it.copy(
                    loading = false, categories = freshCategories, products = freshProducts,
                    canLoadMore = products != null && page < totalPages,
                    offline = products == null || categories == null,
                    error = if (products == null && freshProducts.isEmpty()) "Products could not load. Try again." else null,
                ) }
                val freshDeals = d.await()?.takeIf { it.success }?.data?.all.orEmpty().take(8)
                val freshBanners = b.await()?.takeIf { it.success }?.data?.banners.orEmpty()
                val unread = notif?.await()?.body()?.unreadCount ?: 0
                _state.update { it.copy(banners = freshBanners, dealsRaw = freshDeals, unreadNotifications = unread) }
                if (products != null && categories != null) {
                    persistSnapshot(freshBanners, freshCategories, freshDeals, freshProducts, StatsDto())
                }
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            Log.w(TAG, "home refresh failed: ${e.message}")
            degrade("Network error while loading Home. Check your connection and retry.")
        }
    }

    private suspend fun fetchPage(pageNumber: Int, replace: Boolean) {
        try {
            val client = api ?: return
            // Non-2xx throws (bare ApiEnvelope return) — the catch below turns
            // it into the offline degrade, keeping visible rows mounted.
            val envelope = client.products(page = pageNumber)
            envelope.pagination?.let {
                page = it.page
                totalPages = it.totalPages
            }
            val incoming = envelope.data.orEmpty().filter { fresh -> fresh.id.isNotBlank() }
            // Append with key-dedup — server reshuffles can repeat an id and a
            // duplicate LazyColumn key is a hard crash (DealsViewModel rule).
            val merged = if (replace) incoming else {
                val seen = _state.value.products.mapTo(HashSet()) { it.id }
                _state.value.products + incoming.filter { seen.add(it.id) }
            }
            _state.value = _state.value.copy(
                loading = false,
                loadingMore = false,
                products = merged,
                canLoadMore = page < totalPages,
                offline = false,
            )
        } catch (ce: CancellationException) {
            throw ce
        } catch (_: Exception) {
            _state.update { it.copy(loadingMore = false, offline = true, canLoadMore = false) }
        }
    }

    private suspend fun degrade(message: String) {
        val snapshot = _state.value
        if (snapshot.products.isNotEmpty() || snapshot.categories.isNotEmpty()) {
            _state.value = snapshot.copy(loading = false, loadingMore = false, offline = true, canLoadMore = false)
            return
        }
        val saved = withContext(Dispatchers.IO) { readSnapshot() }
        if (saved != null && (saved.products.isNotEmpty() || saved.categories.isNotEmpty())) {
            page = 1
            totalPages = 1
            _state.update { it.copy(
                loading = false,
                banners = saved.banners,
                categories = saved.categories,
                dealsRaw = saved.dealsRaw,
                products = saved.products,
                stats = saved.stats,
                canLoadMore = false,
                offline = true,
            ) }
        } else {
            _state.update { it.copy(loading = false, error = message) }
        }
    }

    private fun persistSnapshot(
        banners: List<BannerDto>,
        categories: List<CategoryDto>,
        deals: List<com.zylod.wholesale.data.api.DealDto>,
        products: List<ProductDto>,
        stats: StatsDto,
    ) {
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                val raw = ApiClient.json.encodeToString(
                    HomeSnapshot.serializer(),
                    HomeSnapshot(banners, categories, deals, products, stats),
                )
                appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putString(KEY, raw).apply()
            }.onFailure { Log.w(TAG, "home cache write failed: ${it.message}") }
        }
    }

    private fun readSnapshot(): HomeSnapshot? = runCatching {
        val raw = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            ?: return null
        ApiClient.json.decodeFromString(HomeSnapshot.serializer(), raw)
    }.onFailure { Log.w(TAG, "home cache read failed: ${it.message}") }.getOrNull()

    private companion object {
        const val TAG = "ZylodHome"
        const val PREFS = "zylod_config"
        const val KEY = "native_home_cache"
    }
}
