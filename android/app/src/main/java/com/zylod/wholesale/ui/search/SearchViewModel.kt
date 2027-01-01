package com.zylod.wholesale.ui.search

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.discovery.*
import com.zylod.wholesale.ui.home.normalizeHomeOrigin
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.Response
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.POST
import java.util.concurrent.TimeUnit

internal data class SearchUiState(
    val query: String = "",
    val searching: Boolean = false,
    val results: List<DiscoveryProduct> = emptyList(),
    val recent: List<String> = emptyList(),
    val page: Int = 0,
    val totalPages: Int = 0,
    val total: Int = 0,
    val loadingMore: Boolean = false,
    val offline: Boolean = false,
    val error: Boolean = false,
    val appendError: Boolean = false,
    val searchedQuery: String = "",
    val origin: String? = null,
    val sort: SearchSort = SearchSort.MATCHES,
    val category: String? = null,
    val categories: List<CategoryDto> = emptyList(),
    val basis: DiscoveryBasis? = null,
    val selection: List<String> = emptyList(),
    val selectedVariants: Map<String,String> = emptyMap(),
) {
    val visibleResults get() = rankedSearchRows(results, sort, basis)
    val bases get() = results.mapNotNull { it.basis() }.distinct()
    val canLoadMore get() = !searching && !loadingMore && !offline && page > 0 && page < totalPages
}

@Serializable private data class RecentQueries(val items: List<String> = emptyList())
@Serializable internal data class RecordedSearchId(val id:String)
@Serializable internal data class SearchHistorySubmission(val query: String, val searchType: String, val resultCount: Int, val filters: String?)
internal interface SearchHistoryWriteApi {
    @POST("api/search/history")
    suspend fun record(@Body body: SearchHistorySubmission): Response<ApiEnvelope<RecordedSearchId>>
}

internal class SearchViewModel(private val appContext: Context) : ViewModel() {
    private val _state = MutableStateFlow(SearchUiState(recent = readRecent()))
    val state: StateFlow<SearchUiState> = _state
    private var publicJob: Job? = null
    private var searchJob: Job? = null
    private var appendJob: Job? = null
    private var generation = 0
    private var api: DiscoveryCatalogApi? = null
    private var routeKey: Pair<String,String?>? = null

    fun start(initialQuery: String, initialCategory: String?) {
        loadDiscovery()
        val canonical = canonicalSearchQuery(initialQuery)
        val key = canonical to initialCategory
        if (routeKey == key) return
        routeKey = key
        if (canonical.isNotBlank() && (canonical != _state.value.searchedQuery || initialCategory != _state.value.category)) {
            _state.update { it.copy(category = initialCategory) }
            submit(canonical)
        }
    }
    fun syncDeviceRecents() {
        val next = if (SessionManager.token() == null) readRecent() else emptyList()
        if (next != _state.value.recent) _state.update { it.copy(recent = next) }
    }
    private fun loadDiscovery() {
        syncDeviceRecents()
        if (publicJob?.isActive == true) return
        publicJob = viewModelScope.launch {
            try {
                val base = normalizeHomeOrigin(ServerConfig.resolve(appContext))
                if (_state.value.origin == null) _state.update { it.copy(origin=base) }
                val retrofit = ApiClient.retrofit(base)
                launch {
                    try {
                        val response = retrofit.create(DiscoveryCatalogApi::class.java).categories()
                        val cats = response.body()?.takeIf { response.isSuccessful && it.success }?.data
                        if (cats != null && (_state.value.origin == null || _state.value.origin == base))
                            _state.update { it.copy(categories = cats.filter { c -> !c.slug.isNullOrBlank() && c.name.isNotBlank() }.distinctBy { c -> c.id }) }
                    } catch (e: CancellationException) { throw e } catch (_: Exception) { }
                }
            } catch (e: CancellationException) { throw e } catch (_: Exception) { }
        }
    }
    private suspend fun ownerRetrofit(token: String): Retrofit? {
        val base = _state.value.origin ?: normalizeHomeOrigin(ServerConfig.resolve(appContext))
        if (token != SessionManager.token()) return null
        val client = OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS)
            .addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("Authorization", "Bearer " + token).build()) }.build()
        return Retrofit.Builder().baseUrl(base + "/").client(client)
            .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
    }
    fun onQueryChange(raw: String) {
        val draft = raw.take(200)
        val term = canonicalSearchQuery(draft)
        _state.update { it.copy(query = draft) }
        startQuery(term, explicit = false, debounce = true)
    }
    fun submit(raw: String) {
        val term = canonicalSearchQuery(raw)
        _state.update { it.copy(query = term) }
        startQuery(term, explicit = true, debounce = false, preserve = true)
    }
    fun setCategory(category: String?) {
        if (_state.value.category == category) return
        _state.update { it.copy(category = category, basis = null, sort = SearchSort.MATCHES) }
        startQuery(canonicalSearchQuery(_state.value.query), explicit = false, debounce = false, force = true)
    }
    fun setSort(sort: SearchSort, basis: DiscoveryBasis? = null) {
        if (sort.exactBasisRequired && basis == null) return
        val before = _state.value
        if (before.sort == sort && before.basis == basis) return
        _state.update { it.copy(sort = sort, basis = basis) }
        // Exact price is ordered within already loaded rows and new pages are
        // merged and re-sorted. The UI labels that scope explicitly.
        if (sort.field == before.sort.field && sort.order == before.sort.order && before.page > 0 && !before.searching) return
        startQuery(canonicalSearchQuery(before.query), explicit = false, debounce = false, force = true)
    }
    fun refresh() {
        val query = canonicalSearchQuery(_state.value.query)
        if (query.isNotBlank()) startQuery(query, explicit = false, debounce = false, preserve = true)
        else loadDiscovery()
    }
    fun toggleComparison(id: String) {
        val current = _state.value
        if (current.results.none { it.row.id == id } || current.offline || current.searching) return
        _state.update {
            if (id in it.selection) it.copy(selection = it.selection.filterNot { q -> q == id }, selectedVariants = it.selectedVariants - id)
            else if (it.selection.size < 4) {
                val option = it.results.firstOrNull { r -> r.row.id == id }?.optionMatch?.variantId
                it.copy(selection = it.selection + id, selectedVariants = if (option != null) it.selectedVariants + (id to option) else it.selectedVariants)
            } else it
        }
    }
    fun clearComparison() { _state.update { it.copy(selection = emptyList(), selectedVariants = emptyMap()) } }
    private fun startQuery(term: String, explicit: Boolean, debounce: Boolean, force: Boolean = false, preserve: Boolean = false) {
        val before = _state.value
        if (!force && !explicit && !preserve && term == before.searchedQuery && before.page > 0 && !before.offline && !before.searching) return
        searchJob?.cancel(); appendJob?.cancel()
        val attempt = ++generation
        val same = term == before.searchedQuery && before.page > 0
        val keep = preserve && same
        if (term.isBlank()) {
            _state.update { it.copy(results = emptyList(), page = 0, totalPages = 0, total = 0, searchedQuery = "",
                searching = false, loadingMore = false, offline = false, error = false, appendError = false, basis = null, sort = SearchSort.MATCHES) }
            return
        }
        _state.update {
            it.copy(searchedQuery = term, searching = true, loadingMore = false, offline = false, error = false, appendError = false,
                results = if (keep) it.results else emptyList(), page = if (keep) it.page else 0,
                totalPages = if (keep) it.totalPages else 0, total = if (keep) it.total else 0,
                selection = it.selection, selectedVariants = it.selectedVariants,
                basis = if (same || force) it.basis else null, sort = if (!same && !force && it.sort.exactBasisRequired) SearchSort.MATCHES else it.sort)
        }
        val token = SessionManager.token()
        searchJob = viewModelScope.launch {
            try {
                if (debounce) delay(300L)
                val base = normalizeHomeOrigin(ServerConfig.resolve(appContext))
                if (attempt != generation) return@launch
                if (_state.value.origin != null && _state.value.origin != base)
                    _state.update { it.copy(results = emptyList(), page = 0, totalPages = 0, selection = emptyList(), selectedVariants = emptyMap(), basis = null,
                        sort = SearchSort.MATCHES, categories = emptyList()) }
                _state.update { it.copy(origin = base) }
                syncDeviceRecents()
                val bound = ApiClient.retrofit(base).create(DiscoveryCatalogApi::class.java)
                api = bound
                fetch(bound, term, 1, attempt, explicit, token)
            } catch (e: CancellationException) { throw e } catch (_: Exception) { fail(attempt, false) }
        }
    }
    fun loadMore() {
        val s = _state.value
        val bound = api ?: return
        if (!s.canLoadMore) return
        val attempt = generation
        _state.update { it.copy(loadingMore = true, appendError = false) }
        appendJob = viewModelScope.launch {
            try { fetch(bound, s.searchedQuery, s.page + 1, attempt, false, null) }
            catch (e: CancellationException) { throw e } catch (_: Exception) { fail(attempt, true) }
        }
    }
    private suspend fun fetch(api: DiscoveryCatalogApi, term: String, page: Int, attempt: Int, explicit: Boolean, token: String?) {
        val s = _state.value
        val response = api.products(s.sort.field, s.sort.order, page, category = s.category, search = term)
        val body = response.body()?.takeIf { response.isSuccessful && it.success } ?: return fail(attempt, page != 1)
        val rows = body.data ?: return fail(attempt, page != 1)
        val p = body.pagination?.takeIf { validDiscoveryPage(it, page) } ?: return fail(attempt, page != 1)
        val valid = rows.mapNotNull { discoveryRow(it, DiscoveryMode.TRENDING) }
        if (rows.isNotEmpty() && valid.isEmpty()) return fail(attempt, page != 1)
        if (attempt != generation) return
        _state.update {
            it.copy(results = appendDistinct(if (page == 1) emptyList() else it.results, valid) { row -> row.row.id },
                page = p.page, totalPages = p.totalPages, total = p.total, searching = false, loadingMore = false,
                error = false, offline = false, appendError = false)
        }
        if (explicit && page == 1) recordExplicit(term, p.total, token, s)
    }
    private fun fail(attempt: Int, append: Boolean) {
        if (attempt != generation) return
        _state.update { it.copy(searching = false, loadingMore = false, appendError = append,
            error = !append && it.page == 0, offline = !append && it.page > 0) }
    }
    private fun recordExplicit(query: String, count: Int, token: String?, searched: SearchUiState) {
        if (SessionManager.token() != token) return
        if (token == null) { rememberRecent(query); return }
        val filters = kotlinx.serialization.json.buildJsonObject {
            searched.category?.let { put("category", kotlinx.serialization.json.JsonPrimitive(it)) }
            run {
                // A scoped client-side price/quantity sort is not a catalog-wide order.
                if (searched.sort.exactBasisRequired) put("localComparableSort", kotlinx.serialization.json.JsonPrimitive(searched.sort.name))
                else {
                    put("sortBy", kotlinx.serialization.json.JsonPrimitive(searched.sort.field))
                    put("sortOrder", kotlinx.serialization.json.JsonPrimitive(searched.sort.order))
                }
            }
        }.takeIf { it.isNotEmpty() }?.toString()
        viewModelScope.launch {
            try {
                val retrofit = ownerRetrofit(token) ?: return@launch
                retrofit.create(SearchHistoryWriteApi::class.java).record(SearchHistorySubmission(query, "text", count, filters))
            } catch (e: CancellationException) { throw e } catch (_: Exception) { }
        }
    }
    private fun rememberRecent(query: String) {
        val next = (listOf(query) + _state.value.recent.filterNot { it == query }).take(8)
        _state.update { it.copy(recent = next) }
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                val raw = ApiClient.json.encodeToString(RecentQueries.serializer(), RecentQueries(next))
                appContext.getSharedPreferences("zylod_config", Context.MODE_PRIVATE).edit().putString("native_search_recent", raw).apply()
            }
        }
    }
    private fun readRecent(): List<String> = runCatching {
        val raw = appContext.getSharedPreferences("zylod_config", Context.MODE_PRIVATE).getString("native_search_recent", null) ?: return emptyList()
        ApiClient.json.decodeFromString(RecentQueries.serializer(), raw).items
    }.getOrDefault(emptyList())
}
