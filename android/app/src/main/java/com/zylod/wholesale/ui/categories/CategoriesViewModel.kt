package com.zylod.wholesale.ui.categories

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.CategoryDto
import com.zylod.wholesale.data.api.ServerConfig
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

/** Native Categories retains the actual complete public tree, including known
 * empty results. Offline snapshots and in-flight requests belong to one server. */
data class CategoriesUiState(
    val savedAt:Long?=null,
    val loading: Boolean = true,
    val categories: List<CategoryDto> = emptyList(),
    val offline: Boolean = false,
    val error: String? = null,
)

@Serializable
private data class CategoriesSnapshot(val categories: List<CategoryDto> = emptyList(),val savedAt:Long?=null)

class CategoriesViewModel(private val appContext: Context) : ViewModel() {
    private val _state = MutableStateFlow(CategoriesUiState())
    val state: StateFlow<CategoriesUiState> = _state.asStateFlow()
    private var activeBase: String? = null
    private var hasSnapshot = false
    @Volatile private var generation = 0
    private var refreshJob: Job? = null

    fun refresh() {
        val attempt = ++generation
        refreshJob?.cancel()
        var requestedBase = ServerConfig.cached(appContext)
        // Old rows must not stay tappable during a new host's cache read.
        if (activeBase != requestedBase) {
            activeBase = requestedBase
            hasSnapshot = false
            _state.value = CategoriesUiState()
        } else {
            _state.update { it.copy(loading = !hasSnapshot, error = null) }
        }
        refreshJob = viewModelScope.launch {
            var saved = requestedBase?.let { readSnapshot(it) }
            if (attempt != generation) return@launch
            if (!hasSnapshot && saved != null) {
                hasSnapshot = true
                _state.value = CategoriesUiState(loading = false, categories = saved.categories, offline = true,savedAt=saved.savedAt)
            }
            try {
                val base = ServerConfig.resolve(appContext)
                if (attempt != generation) return@launch
                if (base != requestedBase) {
                    requestedBase = base
                    activeBase = base
                    hasSnapshot = false
                    _state.value = CategoriesUiState()
                    saved = readSnapshot(base)
                    if (attempt != generation) return@launch
                    if (saved != null) {
                        hasSnapshot = true
                        _state.value = CategoriesUiState(loading = false, categories = saved.categories, offline = true,savedAt=saved.savedAt)
                    }
                }
                val envelope = ApiClient.retrofit(base).create(com.zylod.wholesale.data.api.NativeCategoryDirectoryApi::class.java).directory()
                if (attempt != generation) return@launch
                val result = envelope.data?.takeIf { envelope.success } ?: error("Directory unavailable")
                val rows = result.filter { it.id.isNotBlank() && it.name.isNotBlank() }.distinctBy { it.id }
                if (result.isNotEmpty() && rows.isEmpty()) error("Directory rows unavailable")
                activeBase = base
                hasSnapshot = true
                val time=System.currentTimeMillis()
                _state.value = CategoriesUiState(loading = false, categories = rows,savedAt=time,offline=envelope.meta?.snapshot=="stale")
                // Preserve successful empty directories, too. A refresh may
                // never resurrect the former host or an older nonempty result.
                writeSnapshot(base, rows, attempt,time)
            } catch (ce: CancellationException) {
                throw ce
            } catch (_: Exception) {
                if (attempt != generation) return@launch
                val fallback = if (activeBase == requestedBase && hasSnapshot)
                    CategoriesSnapshot(_state.value.categories,_state.value.savedAt) else saved
                _state.value = fallback?.let {
                    CategoriesUiState(loading = false, categories = it.categories, offline = true,savedAt=it.savedAt)
                } ?: CategoriesUiState(loading = false, error = "Could not load the category directory. Check your connection and retry.")
            }
        }
    }

    private suspend fun readSnapshot(base: String): CategoriesSnapshot? = withContext(Dispatchers.IO) {
        runCatching {
            val raw = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(directoryCacheKey(base), null) ?: return@runCatching null
            ApiClient.json.decodeFromString(CategoriesSnapshot.serializer(), raw)
        }.getOrNull()
    }

    private suspend fun writeSnapshot(base: String, rows: List<CategoryDto>, attempt: Int,time:Long) = withContext(Dispatchers.IO) {
        if (generation != attempt) return@withContext
        val raw = runCatching {
            ApiClient.json.encodeToString(CategoriesSnapshot.serializer(), CategoriesSnapshot(rows,time))
        }.getOrNull() ?: return@withContext
        // A local disk/cache failure is not a failed live catalog response.
        if (generation == attempt) runCatching {
            appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putString(directoryCacheKey(base), raw).apply()
        }
    }

    private companion object { const val PREFS = "zylod_config" }
}
