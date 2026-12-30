package com.zylod.wholesale.ui.compare

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.discovery.*
import com.zylod.wholesale.ui.home.normalizeHomeOrigin
import com.zylod.wholesale.ui.search.canonicalSearchQuery
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

internal data class NativeCompareState(
    val ids: List<String> = emptyList(),
    val variants: Map<String,String> = emptyMap(),
    val products: List<NativeCompareProductDto?> = emptyList(),
    val origin: String? = null,
    val loading: Boolean = false,
    val error: Boolean = false,
    val missing: Boolean = false,
    val picker: List<DiscoveryProduct> = emptyList(),
    val pickerQuery: String = "",
    val pickerPage: Int = 0,
    val pickerPages: Int = 0,
    val pickerLoading: Boolean = false,
    val pickerError: Boolean = false,
)
internal class NativeCompareViewModel(private val context: Context) : ViewModel() {
    private val _state = MutableStateFlow(NativeCompareState())
    val state: StateFlow<NativeCompareState> = _state
    private var compareJob: Job? = null
    private var pickerJob: Job? = null
    private var requestKey: Pair<List<String>,Map<String,String>>? = null
    private var generation = 0
    private var pickerGeneration = 0

    fun start(ids: List<String>, variants: Map<String,String>) {
        val key = ids to variants
        if (requestKey == key) return
        requestKey = key
        _state.update { it.copy(ids = ids, variants = variants, products = emptyList()) }
        refresh()
    }
    fun add(product: DiscoveryProduct) {
        val id = product.row.id
        val s = _state.value
        if (id in s.ids || s.ids.size >= 4 || compareIds(id) != listOf(id)) return
        val variant = product.optionMatch?.variantId
        _state.update { it.copy(ids = it.ids + id,
            variants = if (variant != null) it.variants + (id to variant) else it.variants) }
        refresh()
    }
    fun remove(id: String) {
        if (id !in _state.value.ids) return
        _state.update { it.copy(ids = it.ids.filterNot { q -> q == id }, variants = it.variants - id) }
        refresh()
    }
    fun selectVariant(productId: String, variant: String?) {
        val row = _state.value.products.filterNotNull().singleOrNull { it.id == productId } ?: return
        if (variant != null && row.variants?.singleOrNull { it.id == variant && validRecordedVariantIdentity(it.variantName,it.variantValue,it.skuWire) } == null) return
        _state.update { it.copy(variants = if (variant == null) it.variants - productId else it.variants + (productId to variant)) }
    }
    fun refresh() {
        compareJob?.cancel()
        val attempt = ++generation
        val ids = _state.value.ids
        _state.update { it.copy(products = emptyList(), loading = ids.size >= 2, error = false, missing = false) }
        if (ids.size < 2) return
        compareJob = viewModelScope.launch {
            try {
                val origin = normalizeHomeOrigin(ServerConfig.resolve(context))
                if (attempt != generation) return@launch
                val before = _state.value.origin
                if (before != null && before != origin) {
                    // Product IDs belong to the backend selected when the
                    // buyer reviewed them. Do not reuse IDs across origins.
                    _state.value = NativeCompareState(origin=origin,error=true)
                    return@launch
                }
                _state.update { it.copy(origin = origin) }
                val response = ApiClient.retrofit(origin).create(NativeCompareApi::class.java).compare(ids.joinToString(","))
                if (attempt != generation) return@launch
                if (response.code() == 404) {
                    _state.update { it.copy(loading=false,missing=true,products=ids.map { null }) };return@launch
                }
                val data = response.body()?.takeIf { response.isSuccessful && it.success }?.data
                val rows = data?.products
                if (rows == null || data.totalItems != rows.size || rows.any { it.id !in ids || it.name.isBlank() }) {
                    _state.update { it.copy(loading=false,error=true) }; return@launch
                }
                val ordered = compareOrderedRows(ids, rows)
                _state.update { it.copy(products=ordered,loading=false,missing=ordered.any { row -> row == null }) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { if (attempt == generation) _state.update { it.copy(loading=false,error=true) } }
        }
    }
    fun findProducts(raw: String) {
        val query = canonicalSearchQuery(raw)
        pickerJob?.cancel()
        val attempt = ++pickerGeneration
        _state.update { it.copy(picker=emptyList(),pickerQuery=query,pickerPage=0,pickerPages=0,pickerLoading=true,pickerError=false) }
        pickerJob = viewModelScope.launch { fetchPicker(query,1,attempt) }
    }
    fun moreProducts() {
        val s = _state.value
        if (s.pickerLoading || s.pickerPage <= 0 || s.pickerPage >= s.pickerPages) return
        _state.update { it.copy(pickerLoading=true,pickerError=false) }
        val attempt = pickerGeneration
        pickerJob = viewModelScope.launch { fetchPicker(s.pickerQuery,s.pickerPage+1,attempt) }
    }
    private suspend fun fetchPicker(query: String, page: Int, attempt: Int) {
        try {
            val origin = normalizeHomeOrigin(ServerConfig.resolve(context))
            if (attempt != pickerGeneration) return
            if (_state.value.origin != null && _state.value.origin != origin) {
                compareJob?.cancel(); ++generation
                _state.value = NativeCompareState(origin=origin,pickerError=true)
                return
            }
            _state.update { it.copy(origin=origin) }
            val response = ApiClient.retrofit(origin).create(DiscoveryCatalogApi::class.java).products("createdAt",page=page,search=query.ifBlank { null })
            val body = response.body()?.takeIf { response.isSuccessful && it.success }
            val raw = body?.data
            val pagination = body?.pagination
            val rows = raw?.mapNotNull { discoveryRow(it,DiscoveryMode.NEW) }
            if (attempt != pickerGeneration) return
            if (raw == null || rows == null || !validDiscoveryPage(pagination,page) || raw.isNotEmpty() && rows.isEmpty()) {
                _state.update { it.copy(pickerLoading=false,pickerError=true) }; return
            }
            _state.update { it.copy(picker=appendDistinct(if(page==1) emptyList() else it.picker,rows){ r->r.row.id },
                pickerPage=page,pickerPages=pagination!!.totalPages,pickerLoading=false,pickerError=false) }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { if (attempt == pickerGeneration) _state.update { it.copy(pickerLoading=false,pickerError=true) } }
    }
}
