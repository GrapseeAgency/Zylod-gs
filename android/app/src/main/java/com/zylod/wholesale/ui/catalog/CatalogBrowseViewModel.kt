package com.zylod.wholesale.ui.catalog

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.CatalogWindowApi
import com.zylod.wholesale.util.CacheTrim
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.ensureActive
import kotlinx.serialization.Serializable

internal data class BrowseCatalogState(
    val loading: Boolean = true,
    val products: List<ProductDto> = emptyList(),
    val total: Int? = null,
    val offline: Boolean = false,
    val error: String? = null,
    val canLoadMore: Boolean = false,
    val loadingMore: Boolean = false,
    val appendFailed: Boolean = false,
)

@Serializable
private data class BrowseSnapshot(val products: List<ProductDto>, val total: Int? = null)

/** Home's real browse destinations: typed query, server-bound pagination,
 * explicit empty response, no global Room fallback for a filtered category. */
internal class CatalogBrowseViewModel(private val context: Context) : ViewModel() {
    private val _state = MutableStateFlow(BrowseCatalogState())
    val state: StateFlow<BrowseCatalogState> = _state.asStateFlow()
    private val _branch=MutableStateFlow<com.zylod.wholesale.data.api.CategoryDto?>(null)
    val branch=_branch.asStateFlow()
    private var branchJob:Job?=null
    private var query: BrowseCatalogQuery? = null
    private var activeBase: String? = null
    private var hasCurrentSnapshot = false
    @Volatile private var generation = 0
    private var page = 0
    private var totalPages = 0
    private var refreshJob: Job? = null
    private var moreJob: Job? = null

    fun enter(next: BrowseCatalogQuery){
        if(query!=next || activeBase!=ServerConfig.cached(context))refresh(next)
    }
    fun refresh(next: BrowseCatalogQuery) {
        val same = next == query
        query = next
        val attempt = ++generation
        branchJob?.cancel();_branch.value=null
        refreshJob?.cancel()
        moreJob?.cancel()
        page = 0
        totalPages = 0
        if (!next.valid) {
            activeBase = null
            hasCurrentSnapshot = false
            _state.value = BrowseCatalogState(loading = false, error = "Choose a category to browse its products.")
            return
        }
        // Drop another query or host's visible rows synchronously, before a
        // suspended cache read can expose their IDs and checkout terms.
        var requestedBase = ServerConfig.cached(context)
        if (!same || activeBase != requestedBase) {
            activeBase = requestedBase
            hasCurrentSnapshot = false
            _state.value = BrowseCatalogState()
        } else {
            _state.update { it.copy(loading = it.products.isEmpty() && !it.offline,
                error = null, loadingMore = false, canLoadMore = false, appendFailed = false) }
        }

        refreshJob = viewModelScope.launch {
            var saved = requestedBase?.let { readCache(next, it) }
            if (attempt != generation) return@launch
            if ((!same || activeBase != requestedBase || !hasCurrentSnapshot) && saved != null) {
                activeBase = requestedBase
                hasCurrentSnapshot = true
                _state.value = BrowseCatalogState(loading = false, products = saved.products, total = saved.total, offline = true)
            }
            try {
                val base = ServerConfig.resolve(context)
                if (attempt != generation) return@launch
                if (base != requestedBase) {
                    requestedBase = base
                    saved = readCache(next, base)
                    // A previous host's product IDs/prices are not a cache for
                    // this host, even when the category slug is identical.
                    activeBase = base
                    hasCurrentSnapshot = saved != null
                    _state.value = saved?.let {
                        BrowseCatalogState(loading = false, products = it.products, total = it.total, offline = true)
                    } ?: BrowseCatalogState()
                }
                if(!next.category.isNullOrBlank()||!next.categoryId.isNullOrBlank())branchJob=viewModelScope.launch{
                    try{
                        val d=ApiClient.retrofit(base).create(com.zylod.wholesale.data.api.NativeCategoryDirectoryApi::class.java).directory()
                        if(d.success && d.meta?.snapshot!="stale" && attempt==generation && activeBase==base){
                            val selection=com.zylod.wholesale.ui.categories.directoryCategories(d.data.orEmpty()).map{it.category}.singleOrNull{
                                (next.category.isNullOrBlank()||it.slug==next.category) && (next.categoryId.isNullOrBlank()||it.id==next.categoryId)
                            }
                            _branch.value=selection
                        }
                    }catch(e:CancellationException){throw e}catch(_:Exception){/* optional directory; exact product result remains independent */}
                }
                val envelope = client(base).products(next.wire(next.startPage))
                val rows = envelope.data?.takeIf { envelope.success } ?: error("Catalog unavailable")
                if (attempt != generation) return@launch
                val products = rows.filter { it.id.isNotBlank() && it.name.isNotBlank() }.distinctBy { it.id }
                if (rows.isNotEmpty() && products.isEmpty()) error("Catalog rows unavailable")
                activeBase = base
                hasCurrentSnapshot = true
                val window=requireNotNull(envelope.pagination)
                check(window.page==next.startPage && window.limit==next.limit && window.total>=0 && window.totalPages>=0)
                page=window.page
                totalPages=window.totalPages
                val total = envelope.pagination?.total
                _state.value = BrowseCatalogState(loading = false, products = products, total = total,
                    canLoadMore = products.isNotEmpty() && page < totalPages)
                // Save successful empty results too; never resurrect an older
                // nonempty category after a current explicit empty response.
                persistCache(next, base, products, total, attempt)
            } catch (ce: CancellationException) {
                throw ce
            } catch (_: Exception) {
                if (attempt != generation) return@launch
                val current = _state.value
                val fallback = if (activeBase == requestedBase && hasCurrentSnapshot)
                    BrowseSnapshot(current.products, current.total) else saved
                _state.value = fallback?.let {
                    BrowseCatalogState(loading = false, products = it.products, total = it.total, offline = true)
                } ?: BrowseCatalogState(loading = false, error = "Could not load this catalog. Check your connection and retry.")
            }
        }
    }

    fun retry() { query?.let(::refresh) }

    fun loadMore() {
        val currentQuery = query ?: return
        val base = activeBase ?: return
        val state = _state.value
        if (state.loading || state.loadingMore || state.offline || state.error != null ||
            (!state.canLoadMore && !state.appendFailed) || page >= totalPages) return
        val nextPage = page + 1
        val attempt = generation
        _state.update { it.copy(loadingMore = true, appendFailed = false) }
        moreJob = viewModelScope.launch {
            try {
                val envelope = client(base).products(currentQuery.wire(nextPage))
                val rows = envelope.data?.takeIf { envelope.success } ?: error("Catalog unavailable")
                if (attempt != generation || base != activeBase) return@launch
                val incoming = rows.filter { it.id.isNotBlank() && it.name.isNotBlank() }.distinctBy { it.id }
                if (rows.isNotEmpty() && incoming.isEmpty()) error("Catalog rows unavailable")
                val merged = (_state.value.products + incoming).distinctBy { it.id }
                val window=requireNotNull(envelope.pagination)
                check(window.page==nextPage && window.limit==currentQuery.limit && window.total>=0 && window.totalPages>=0)
                page=window.page
                totalPages=window.totalPages
                val total = envelope.pagination?.total ?: _state.value.total
                _state.value = BrowseCatalogState(loading = false, products = merged, total = total,
                    canLoadMore = incoming.isNotEmpty() && page < totalPages)
                persistCache(currentQuery, base, merged, total, attempt)
            } catch (ce: CancellationException) {
                throw ce
            } catch (_: Exception) {
                if (attempt == generation) _state.update {
                    it.copy(loadingMore = false, canLoadMore = false, appendFailed = true)
                }
            }
        }
    }

    private fun client(base:String):CatalogWindowApi=ApiClient.retrofit(base).create(CatalogWindowApi::class.java)

    private suspend fun readCache(query: BrowseCatalogQuery, base: String): BrowseSnapshot? = withContext(Dispatchers.IO) {
        runCatching {
            val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(PREFIX + query.cacheKey(base), null) ?: return@runCatching null
            ApiClient.json.decodeFromString(BrowseSnapshot.serializer(), raw)
        }.getOrNull()
    }

    private suspend fun persistCache(query: BrowseCatalogQuery, base: String, products: List<ProductDto>,
        total: Int?, attempt: Int) = withContext(Dispatchers.IO) {
        if (attempt != generation) return@withContext
        // Bounded snapshots, with real typed price tiers and SKU rows.
        // This write belongs to the refresh/append job, not an independent
        // untracked coroutine that could resurrect an older same-query result.
        val raw = runCatching {
            ApiClient.json.encodeToString(BrowseSnapshot.serializer(), BrowseSnapshot(products.take(120), total))
        }.getOrNull() ?: return@withContext
        ensureActive()
        if (attempt != generation) return@withContext
        runCatching {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(PREFIX + query.cacheKey(base), raw).apply()
            CacheTrim.trim(context, PREFIX, keepN = 12)
        }
        Unit
    }

    companion object {
        private const val PREFS = "zylod_config"
        private const val PREFIX = "native_browse_catalog_"
    }
}
