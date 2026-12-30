package com.zylod.wholesale.ui.home

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.BannerDto
import com.zylod.wholesale.data.api.CategoryDto
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.StatsDto
import com.zylod.wholesale.data.api.WishlistAddRequest
import com.zylod.wholesale.data.api.WishlistApi
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.notifications.NotificationsApi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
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
import okhttp3.Authenticator
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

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
 * an origin-scoped public cache — and the state flips `offline`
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
    val catalogOrigin: String? = null,
    val banners: List<BannerDto> = emptyList(),
    val categories: List<CategoryDto> = emptyList(),
    val deals: List<ProductDto> = emptyList(),
    val dealsRaw: List<com.zylod.wholesale.data.api.DealDto> = emptyList(),
    val offerProgram:HomeOffersAvailability=HomeOffersAvailability.Unknown,
    val products: List<ProductDto> = emptyList(),
    val stats: StatsDto? = null,
    val loadingMore: Boolean = false,
    val canLoadMore: Boolean = false,
    val appendFailed:Boolean=false,
    /** Visible rows are SAVED data, not a live fetch. */
    val offline: Boolean = false,
    // t297 — front-door parity state.
    val searchQuery: String = "",
    val suggestions: List<HomeSuggestion> = emptyList(),
    val suggestionsLoading: Boolean = false,
    val unreadNotifications: Int = 0,
    val deliveryGeneration:Int = 0,
    val deliveryDistricts: HomeDeliveryDistricts = HomeDeliveryDistricts.Guest,
    val wishedIds: Set<String> = emptySet(),
    val wishesReady: Boolean = false,
    val savingIds: Set<String> = emptySet(),
    val feedback: String? = null,
)

@Serializable
internal data class HomeSnapshot(
    val banners: List<BannerDto> = emptyList(),
    val categories: List<CategoryDto> = emptyList(),
    val dealsRaw: List<com.zylod.wholesale.data.api.DealDto> = emptyList(),
    val products: List<ProductDto> = emptyList(),
    val stats: StatsDto? = null,
)

class HomeViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(HomeUiState())
    val state: StateFlow<HomeUiState> = _state.asStateFlow()

    private val origin = HomeOriginScope()
    private var resolvedBase: String? = null
    private var productsKnown = false
    private var categoriesKnown = false
    private var page = 0
    private var totalPages = 1

    private var refreshJob: Job? = null
    private var paginationJob: Job? = null
    private var suggestionsJob: Job? = null
    private var accountJob: Job? = null
    private var accountGeneration = 0
    private var accountToken: String? = null
    private val catalogPrefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val originListener = SharedPreferences.OnSharedPreferenceChangeListener { _, _ ->
        // No independent endpoint selection: observe a real change made by
        // ServerConfig itself, including while Home is already on screen.
        viewModelScope.launch {
            val bound = resolvedBase ?: return@launch
            if (ServerConfig.cached(appContext)?.let(::normalizeHomeOrigin) != normalizeHomeOrigin(bound)) refresh()
        }
    }

    init { catalogPrefs.registerOnSharedPreferenceChangeListener(originListener) }

    override fun onCleared() {
        catalogPrefs.unregisterOnSharedPreferenceChangeListener(originListener)
        super.onCleared()
    }

    /** Home and its ancillary requests use one resolved catalog origin per
     * refresh. The shared ApiClient already memoizes individual host clients. */
    fun refresh() {
        val attempt = origin.begin()
        refreshJob?.cancel()
        paginationJob?.cancel()
        suggestionsJob?.cancel()
        clearAccount()
        resolvedBase = null
        bindOrigin(attempt, ServerConfig.cached(appContext))
        _state.update { it.copy(loading = !productsKnown && !categoriesKnown, loadingMore = false,
            error = null, canLoadMore = false,appendFailed=false, suggestions = emptyList(), suggestionsLoading = false) }
        refreshJob = viewModelScope.launch { fetchFirstPage(attempt) }
    }

    private fun bindOrigin(attempt: Int, base: String?): Boolean {
        val previous = origin.base
        if (!origin.bind(attempt, base)) return false
        if (previous != origin.base) {
            productsKnown = false
            categoriesKnown = false
            page = 0
            totalPages = 1
            _state.value = HomeUiState(catalogOrigin = origin.base, searchQuery = _state.value.searchQuery)
        }
        return true
    }

    /** Another app screen may have resolved a new host while Home was
     * suspended. Never accept or start a request against the former host. */
    private fun current(attempt: Int, base: String): Boolean {
        if (!origin.accepts(attempt, base)) return false
        val configured = ServerConfig.cached(appContext)?.let(::normalizeHomeOrigin)
        if (configured != normalizeHomeOrigin(base)) {
            refresh()
            return false
        }
        return true
    }

    private fun clearAccount() {
        ++accountGeneration
        accountJob?.cancel()
        accountToken = null
        _state.update { it.copy(deliveryGeneration=accountGeneration, deliveryDistricts = if(SessionManager.token()==null) HomeDeliveryDistricts.Guest else HomeDeliveryDistricts.Loading, wishedIds = emptySet(), wishesReady = false,
            savingIds = emptySet(), unreadNotifications = 0, feedback = null) }
    }

    /** Account-only data is never written to the public/offline catalog cache.
     * Retain a response only for the account and origin that requested it. */
    private fun refreshAccount(base: String, attempt: Int) {
        clearAccount()
        val token = SessionManager.token() ?: return
        accountToken = token
        val generation = accountGeneration
        accountJob = viewModelScope.launch {
            coroutineScope {
                val address = async {
                    homeDistricts(safeCall { ApiClient.addressesApi(base).list() }?.takeIf { it.isSuccessful }
                        ?.body()?.takeIf { it.success }?.data)
                }
                val wishes = async { safeCall { fetchWishes(base) } }
                val notifications = async {
                    safeCall { ApiClient.retrofit(base).create(NotificationsApi::class.java).notifications(limit = 1) }
                        ?.takeIf { it.isSuccessful }?.body()?.unreadCount ?: 0
                }
                val location = address.await()
                if (accountCurrent(attempt, base, generation, token)) _state.update { it.copy(deliveryDistricts = location) }
                val ids = wishes.await()
                if (accountCurrent(attempt, base, generation, token)) _state.update { it.copy(wishedIds = ids.orEmpty(), wishesReady = ids != null) }
                val unread = notifications.await()
                if (accountCurrent(attempt, base, generation, token)) _state.update { it.copy(unreadNotifications = unread) }
            }
        }
    }

    private fun accountCurrent(attempt: Int, base: String, generation: Int, token: String): Boolean {
        if (!current(attempt, base) || generation != accountGeneration) return false
        if (token != SessionManager.token()) {
            // Legitimate token rotation can happen inside the shared client.
            // Re-fetch private rows under that credential, never publish a
            // response whose account credential changed in flight.
            refreshAccount(base, attempt)
            return false
        }
        return true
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
        val token = SessionManager.token() ?: return
        val base = resolvedBase ?: return
        val attempt = origin.generation
        if (!current(attempt, base)) return
        val snapshot = _state.value
        if (productId in snapshot.savingIds) return
        if (!snapshot.wishesReady || token != accountToken) {
            _state.update { it.copy(feedback = "Wishlist is not available yet. Try again shortly.") }
            if (accountJob?.isActive != true || token != accountToken) refreshAccount(base, attempt)
            return
        }
        val generation = accountGeneration
        val had = productId in snapshot.wishedIds
        _state.update { it.copy(savingIds = it.savingIds + productId) }
        viewModelScope.launch {
            if (!accountCurrent(attempt, base, generation, token)) return@launch
            // Pin the actual mutation to the credential which reviewed the
            // heart. A concurrent account switch can no longer redirect it
            // through the shared client's late-bound bearer or authenticator.
            val response = safeCall {
                val client = pinnedWishlist(base, token)
                if (had) client.remove(productId) else client.add(WishlistAddRequest(productId))
            }
            if (!accountCurrent(attempt, base, generation, token)) return@launch
            if (response?.code() == 401) {
                refreshAccount(base, attempt) // read-only shared auth refresh; never automatically replay a write
                _state.update { it.copy(feedback = "Your wishlist session changed. Retry after it reloads.") }
                return@launch
            }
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

    private fun pinnedWishlist(base: String, token: String): WishlistApi {
        val client = ApiClient.okHttpClient().newBuilder().apply {
            interceptors().clear()
            authenticator(Authenticator.NONE)
            addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("Authorization", "Bearer $token").build()) }
        }.build()
        return Retrofit.Builder().baseUrl(normalizeHomeOrigin(base) + "/").client(client)
            .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType()))
            .build().create(WishlistApi::class.java)
    }

    fun dismissFeedback() { _state.update { it.copy(feedback = null) } }

    /** Auto-append (guarded: one fetch in flight, in-range pages only). */
    fun loadMore() {
        val s = _state.value
        if (s.loading || s.loadingMore || s.error != null || (!s.canLoadMore && !s.appendFailed)) return
        if (page == 0 || page >= totalPages) return
        val base = resolvedBase ?: return
        val attempt = origin.generation
        if (!current(attempt, base)) return
        val next = page + 1
        _state.update { it.copy(loadingMore = true,appendFailed=false) }
        paginationJob = viewModelScope.launch { fetchPage(attempt, base, next) }
    }

    /**
     * t297 — the home search bar's LIVE TYPEAHEAD. 300 ms debounce (the
     * web's own cadence), prior job canceled on every keystroke, stale
     * answers discarded. Blank input clears instantly — no fetch, no
     * fabricated rows.
     */
    fun onHomeSearchQueryChange(query: String) {
        _state.update { it.copy(searchQuery = query, suggestions = emptyList(), suggestionsLoading = false) }
        scheduleSuggestions()
    }

    private fun scheduleSuggestions() {
        suggestionsJob?.cancel()
        val query = _state.value.searchQuery.trim()
        val base = resolvedBase ?: return
        val attempt = origin.generation
        if (query.isBlank() || !current(attempt, base)) return
        suggestionsJob = viewModelScope.launch {
            delay(300)
            fetchSuggestions(attempt, base, query)
        }
    }

    private suspend fun fetchSuggestions(attempt: Int, base: String, query: String) {
        if (!current(attempt, base) || _state.value.searchQuery.trim() != query) return
        _state.update { it.copy(suggestionsLoading = true) }
        try {
            val response = ApiClient.searchSuggestionsApi(base).suggestions(query, limit = 8)
            if (!current(attempt, base) || _state.value.searchQuery.trim() != query) return
            val data = response.body()?.takeIf { response.isSuccessful && it.success }?.data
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
                    add(HomeSuggestion.Product(id, name, p.thumbnailUrl, p.category?.name))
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
            if (!current(attempt, base) || _state.value.searchQuery.trim() != query) return
            _state.update { it.copy(suggestions = mapped, suggestionsLoading = false) }
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            Log.w(TAG, "home suggestions failed: ${e.message}")
            if (current(attempt, base) && _state.value.searchQuery.trim() == query)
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

    private suspend fun fetchFirstPage(attempt: Int) {
        try {
            origin.base?.let { restoreSnapshot(attempt, it) }
            if (attempt != origin.generation) return
            val base = ServerConfig.resolve(appContext)
            if (!bindOrigin(attempt, base) || !current(attempt, base)) return
            restoreSnapshot(attempt, base)
            if (!current(attempt, base)) return
            resolvedBase = base
            refreshAccount(base, attempt)
            scheduleSuggestions()
            val client = ApiClient.create(base, appContext)

            // Essential catalog renders independently of optional promotions
            // and account lookups. Missing or unsuccessful data isn't empty.
            coroutineScope {
                val b = async { safeCall { client.banners() } }
                val c = async { safeCall { client.categories() } }
                val d = async { safeCall { ApiClient.retrofit(base).create(com.zylod.wholesale.data.api.HomeOffersReadApi::class.java).offers() } }
                val p = async { safeCall { client.products(page = 1) } }
                val categories = knownHomeRows(c.await()) { it.id to it.name }?.take(12)
                val productEnvelope = p.await()
                val products = productEnvelope?.takeIf{it.pagination?.let{meta->meta.page==1 && meta.limit==20 && meta.totalPages>=0}==true}?.let{knownHomeRows(it){p->p.id to p.name}}
                if (!current(attempt, base)) return@coroutineScope
                if (categories == null && products == null) {
                    degrade(attempt, "Can't reach Zylod servers. Check your connection and retry.")
                    return@coroutineScope
                }
                if (categories != null) categoriesKnown = true
                if (products != null) {
                    productsKnown = true
                    page = productEnvelope?.pagination?.page?.takeIf { it == 1 } ?: 1
                    totalPages = productEnvelope?.pagination?.takeIf { it.page == page }?.totalPages?.coerceAtLeast(page) ?: page
                }
                _state.update { it.copy(
                    loading = false, categories = categories ?: it.categories,
                    products = products ?: it.products,
                    canLoadMore = products != null && page < totalPages,
                    offline = products == null || categories == null,
                    error = if (products == null && !productsKnown) "Products could not load. Try again." else null,
                ) }
                val offerRead=d.await()
                val program=homeProgram(offerRead)
                val freshDeals=if(program==HomeOffersAvailability.Paused)emptyList() else offerRead?.takeIf{it.success}?.data?.all.orEmpty().take(8)
                val freshBanners = b.await()?.takeIf { it.success }?.data?.banners.orEmpty()
                if (!current(attempt, base)) return@coroutineScope
                _state.update { it.copy(banners = freshBanners, dealsRaw = freshDeals,offerProgram=program) }
                if (products != null && categories != null) {
                    persistSnapshot(attempt, base, HomeSnapshot(freshBanners, categories, freshDeals, products))
                }
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            if(attempt==origin.generation && resolvedBase==null && SessionManager.token()!=null) _state.update{it.copy(deliveryDistricts=HomeDeliveryDistricts.Failed)}
            Log.w(TAG, "home refresh failed: ${e.message}")
            degrade(attempt, "Network error while loading Home. Check your connection and retry.")
        }
    }

    private suspend fun fetchPage(attempt: Int, base: String, pageNumber: Int) {
        try {
            val envelope = ApiClient.create(base, appContext).products(page = pageNumber)
            if (!current(attempt, base)) return
            val incoming = knownHomeRows(envelope) { it.id to it.name } ?: error("Catalog page unavailable")
            val pagination = envelope.pagination?.takeIf { it.page == pageNumber && it.totalPages >= it.page }
                ?: error("Catalog page number unavailable")
            page = pagination.page
            totalPages = pagination.totalPages
            val seen = _state.value.products.mapTo(HashSet()) { it.id }
            val merged = _state.value.products + incoming.filter { seen.add(it.id) }
            _state.update { it.copy(loadingMore = false,appendFailed=false, products = merged, canLoadMore = page < totalPages) }
        } catch (ce: CancellationException) {
            throw ce
        } catch (_: Exception) {
            if (current(attempt, base)) _state.update { it.copy(loadingMore = false,appendFailed=true, canLoadMore = false) }
        }
    }

    /** A successful empty catalog is still known. A miss is not. */
    private fun degrade(attempt: Int, message: String) {
        if (attempt != origin.generation) return
        val known = productsKnown || categoriesKnown
        _state.update { it.copy(loading = false, loadingMore = false, offline = known, canLoadMore = false,
            error = if (productsKnown) null else message) }
    }

    private suspend fun restoreSnapshot(attempt: Int, base: String) {
        if (productsKnown && categoriesKnown) return
        val saved = withContext(Dispatchers.IO) { readSnapshot(base) } ?: return
        if (!origin.accepts(attempt, base)) return
        val previous = _state.value
        _state.value = previous.copy(
            loading = false, offline = true, canLoadMore = false,
            categories = if (categoriesKnown) previous.categories else saved.categories,
            products = if (productsKnown) previous.products else saved.products,
            banners = saved.banners, dealsRaw = saved.dealsRaw, stats = saved.stats,
        )
        categoriesKnown = true
        productsKnown = true
    }

    private suspend fun persistSnapshot(attempt: Int, base: String, snapshot: HomeSnapshot) = withContext(Dispatchers.IO) {
        if (!origin.accepts(attempt, base)) return@withContext
        runCatching {
            val raw = ApiClient.json.encodeToString(HomeSnapshot.serializer(), snapshot)
            if (origin.accepts(attempt, base)) catalogPrefs.edit().putString(homeCacheKey(base), raw).apply()
        }.onFailure { Log.w(TAG, "home cache write failed: ${it.message}") }
    }

    private fun readSnapshot(base: String): HomeSnapshot? = runCatching {
        val raw = catalogPrefs.getString(homeCacheKey(base), null)
            ?: return null
        ApiClient.json.decodeFromString(HomeSnapshot.serializer(), raw)
    }.onFailure { Log.w(TAG, "home cache read failed: ${it.message}") }.getOrNull()

    private companion object {
        const val TAG = "ZylodHome"
        const val PREFS = "zylod_config"
    }
}
