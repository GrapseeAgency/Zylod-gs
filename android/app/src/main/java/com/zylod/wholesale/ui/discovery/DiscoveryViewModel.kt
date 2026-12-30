package com.zylod.wholesale.ui.discovery

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.home.normalizeHomeOrigin
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal data class DiscoveryState(
    val origin: String? = null,
    val filter: DiscoveryFilter = DiscoveryFilter(),
    val categories: List<CategoryDto> = emptyList(),
    val products: List<DiscoveryProduct> = emptyList(),
    val brands: List<DiscoveryBrandDto> = emptyList(),
    val suppliers: List<SupplierCoreSupplierRow> = emptyList(),
    val availableBases: List<DiscoveryBasis> = emptyList(),
    val supplierSort: String = "newest",
    val page: Int = 0, val totalPages: Int = 0, val total: Int = 0,
    val brandCursor: String? = null, val brandHasMore: Boolean = false,
    val loading: Boolean = true, val appending: Boolean = false,
    val error: Boolean = false, val appendError: Boolean = false,
    val stale: Boolean = false, val categoryError: Boolean = false,
    val supplierPreviewError: Boolean = false,
)

internal class DiscoveryViewModel(private val context: Context, private val mode: DiscoveryMode) : ViewModel() {
    private val _state = MutableStateFlow(DiscoveryState())
    val state: StateFlow<DiscoveryState> = _state
    private var api: DiscoveryCatalogApi? = null
    private var job: Job? = null
    private var generation = 0
    private var brandDirectory: DiscoveryState? = null

    fun start(requested: DiscoveryFilter = _state.value.filter, sort: String = _state.value.supplierSort) {
        val filter = if (mode == DiscoveryMode.BRAND && requested.brand == null) requested.copy(search = requested.search?.take(120)) else requested
        val before = _state.value
        val same = filter == before.filter && sort == before.supplierSort
        job?.cancel()
        val attempt = ++generation
        val keep = same && before.page > 0
        // When selecting a new exact filter, retain actual known basis choices
        // from the same origin until this request is bound; never reuse foreign
        // rows or suggest the previous filter's results as current.
        _state.value = if (keep) before.copy(loading = true, appending = false, error = false, appendError = false, stale = false)
            else DiscoveryState(filter = filter, supplierSort = sort, availableBases = before.availableBases)
        job = viewModelScope.launch {
            try {
                val origin = normalizeHomeOrigin(ServerConfig.resolve(context))
                if (attempt != generation) return@launch
                if (before.origin != null && before.origin != origin) {
                    _state.value = DiscoveryState(origin = origin, filter = filter.copy(basis = null, minPrice = null, maxPrice = null, maxMoq = null), supplierSort = sort)
                } else _state.update { it.copy(origin = origin) }
                val bound = ApiClient.retrofit(origin).create(DiscoveryCatalogApi::class.java)
                api = bound
                if (mode != DiscoveryMode.SUPPLIERS && (mode != DiscoveryMode.BRAND || _state.value.filter.brand != null)) {
                    launch { loadCategories(bound, attempt) }
                }
                if (mode == DiscoveryMode.EXPLORE) launch { loadSupplierPreview(bound, attempt) }
                fetch(bound, 1, attempt, append = false)
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { fail(attempt, append = false) }
        }
    }

    fun openBrand(name: String) {
        if (mode != DiscoveryMode.BRAND || name.isBlank() || _state.value.brands.none { it.name == name }) return
        brandDirectory = _state.value
        start(DiscoveryFilter(brand = name))
    }

    fun closeBrand() {
        if (mode != DiscoveryMode.BRAND) return
        val prior = brandDirectory
        val current = _state.value
        brandDirectory = null
        if (prior != null && prior.origin != null && prior.origin == current.origin) {
            job?.cancel()
            ++generation
            _state.value = prior.copy(loading = false, appending = false)
        } else start(DiscoveryFilter())
    }

    fun loadMore() {
        val s = _state.value
        val bound = api ?: return
        val hasMore = if (mode == DiscoveryMode.BRAND && s.filter.brand == null) s.brandHasMore && s.brandCursor != null else s.page < s.totalPages
        if (s.loading || s.appending || s.stale || s.page <= 0 || !hasMore) return
        val attempt = generation
        _state.update { it.copy(appending = true, appendError = false) }
        viewModelScope.launch {
            try { fetch(bound, s.page + 1, attempt, append = true) }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) { fail(attempt, append = true) }
        }
    }

    private suspend fun loadCategories(api: DiscoveryCatalogApi, attempt: Int) {
        try {
            val response = api.categories()
            val rows = response.body()?.takeIf { response.isSuccessful && it.success }?.data
            if (attempt != generation) return
            _state.update { it.copy(categories = rows.orEmpty().filter { c -> c.id.isNotBlank() && c.name.isNotBlank() && !c.slug.isNullOrBlank() }.distinctBy { c -> c.id },
                categoryError = rows == null) }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { if (attempt == generation) _state.update { it.copy(categoryError = true) } }
    }
    private suspend fun loadSupplierPreview(api: DiscoveryCatalogApi, attempt: Int) {
        try {
            val response = api.suppliers(null, "newest", 1, 6)
            val rows = response.body()?.takeIf { response.isSuccessful && it.success }?.data
            if (attempt != generation) return
            _state.update { it.copy(suppliers = rows.orEmpty().filter(::validSupplier).distinctBy { r -> r.id }, supplierPreviewError = rows == null) }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { if (attempt == generation) _state.update { it.copy(supplierPreviewError = true) } }
    }

    private suspend fun fetch(api: DiscoveryCatalogApi, page: Int, attempt: Int, append: Boolean) {
        val s = _state.value
        val filter = s.filter
        when {
            mode == DiscoveryMode.BRAND && filter.brand == null -> {
                val previousCursor = if (append) s.brandCursor else null
                val response = api.brands(filter.search, page, cursor = previousCursor)
                val body = response.body()?.takeIf { response.isSuccessful && it.success } ?: return fail(attempt, append)
                val raw = body.data ?: return fail(attempt, append)
                val rows = raw.filter(::validBrand)
                if (raw.isNotEmpty() && rows.isEmpty()) return fail(attempt, append)
                val p = body.pagination?.takeIf { validBrandDirectoryPage(it, page, previousCursor) } ?: return fail(attempt, append)
                if (attempt != generation) return
                _state.update { it.copy(brands = appendDistinct(if (append) it.brands else emptyList(), rows) { b -> b.name.orEmpty() },
                    page = p.page, totalPages = p.totalPages, total = p.total, brandCursor = p.nextCursor, brandHasMore = p.hasMore,
                    loading = false, appending = false, error = false, appendError = false, stale = false) }
            }
            mode == DiscoveryMode.SUPPLIERS -> {
                val response = api.suppliers(filter.search, s.supplierSort, page)
                val body = response.body()?.takeIf { response.isSuccessful && it.success } ?: return fail(attempt, append)
                val raw = body.data ?: return fail(attempt, append)
                val rows = raw.filter(::validSupplier)
                if (raw.isNotEmpty() && rows.isEmpty()) return fail(attempt, append)
                val p = body.pagination?.takeIf { validDiscoveryPage(it, page) } ?: return fail(attempt, append)
                if (attempt != generation) return
                _state.update { it.copy(suppliers = appendDistinct(if (append) it.suppliers else emptyList(), rows) { r -> r.id.orEmpty() },
                    page = p.page, totalPages = p.totalPages, total = p.total, loading = false, appending = false, error = false, appendError = false, stale = false) }
            }
            else -> {
                val response = api.products(mode.sortBy, page = page, category = filter.category, search = filter.search,
                    brand = filter.brand, clearance = true.takeIf { mode == DiscoveryMode.CLEARANCE },
                    seasonal = true.takeIf { mode == DiscoveryMode.SEASONAL }, maxMoq = filter.maxMoq)
                val body = response.body()?.takeIf { response.isSuccessful && it.success } ?: return fail(attempt, append)
                val raw = body.data ?: return fail(attempt, append)
                val rows = raw.mapNotNull { discoveryRow(it, mode, filter.brand) }
                if (raw.isNotEmpty() && rows.isEmpty()) return fail(attempt, append)
                val p = body.pagination?.takeIf { validDiscoveryPage(it, page) } ?: return fail(attempt, append)
                if (attempt != generation) return
                val matched = rows.filter(filter::matches)
                _state.update { it.copy(products = appendDistinct(if (append) it.products else emptyList(), matched) { r -> r.row.id },
                    availableBases = (it.availableBases + rows.mapNotNull { r -> r.basis() }).distinct(),
                    page = p.page, totalPages = p.totalPages, total = p.total, loading = false, appending = false, error = false, appendError = false, stale = false) }
            }
        }
    }

    private fun fail(attempt: Int, append: Boolean) {
        if (attempt != generation) return
        _state.update { it.copy(loading = false, appending = false, error = !append && it.page == 0,
            appendError = append, stale = !append && it.page > 0) }
    }
}
