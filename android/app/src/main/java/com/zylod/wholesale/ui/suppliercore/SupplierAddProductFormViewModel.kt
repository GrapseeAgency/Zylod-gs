package com.zylod.wholesale.ui.suppliercore

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.SupplierFormsCategoryNode
import com.zylod.wholesale.data.api.parseSupplierFormsError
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
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody

/**
 * t271 — Add-Product form VM (pageId "supplier-add-product"): the honest
 * Kotlin port of seller-add-product-page.tsx against the canonical
 * productPayloadSchema (src/lib/product-contract.ts).
 *
 *  - GATE: SessionManager token + cached user JSON decide
 *    signedOut / notSupplier(userType) / allowed BEFORE anything renders —
 *    the web AccountGate semantics (an authenticated session WITHOUT a
 *    readable user object is NOT gated to notSupplier). The gate is
 *    re-checked on re-entry through [recheckGate] so signing in from the
 *    login page pushed on top of the gate lands the seller in the form.
 *  - CATEGORIES: GET api/categories is public; the tree is flattened into
 *    "Root" / "Root › Child" breadcrumb options carrying the node's own id.
 *  - IMAGES: ContentResolver-validated picks (size + MIME, t270 KYC rules)
 *    upload ONE AT A TIME through multipart api/uploads/product-media
 *    (field `file`); each row carries its own uploading/ready/error state
 *    and the server's verbatim error. First ready row = thumbnailUrl.
 *  - VALIDATION: every Zod rule + the tier superRefine block mirror the
 *    contract client-side BEFORE any network call, with the same verbatim
 *    messages; garbage numbers surface a per-field message instead of
 *    reaching the wire; exact purchase/BDT grids are validated without
 *    rounding the seller's declared pack, quantities, prices or weight.
 *  - SUBMIT: success ONLY on a real 201 (no fake completion); every server
 *    error line is surfaced verbatim, fieldIssues first-msg-per-field; 401
 *    flips the gate back to signedOut. NO notSeller-from-403 conflation —
 *    403 is a normal error banner (a seller session may still lack its
 *    completed supplierProfiles row).
 */
class SupplierAddProductFormViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(SupplierAddProductFormUiState())
    val state: StateFlow<SupplierAddProductFormUiState> = _state.asStateFlow()

    private var baseUrl: String? = null
    private var uploadJob: Job? = null
    private var nextImageRowId: Long = 1L

    init {
        resolveGate()
    }

    /* ─── Session gate ─── */

    /**
     * Web AccountGate mirror: no token → signedOut; a readable userType that
     * is neither supplier nor admin → notSupplier(userType); a session
     * without a readable user object passes through (web: `user &&` guard);
     * otherwise allowed → pull categories.
     */
    private fun resolveGate() {
        val token = SessionManager.token()
        if (token == null) {
            _state.update { it.copy(authState = SupplierFormsAuthState.SignedOut) }
            return
        }
        val raw = SessionManager.userJson()
        val userType = raw?.let { json ->
            runCatching {
                ApiClient.json.decodeFromString(SupplierFormsSessionUser.serializer(), json)
            }.getOrNull()?.userType.orEmpty().trim()
        } ?: ""
        if (userType.isNotEmpty() && userType != "supplier" && userType != "admin") {
            Log.i(TAG, "gate: notSupplier userType=$userType")
            _state.update { it.copy(authState = SupplierFormsAuthState.NotSupplier(userType)) }
            return
        }
        Log.i(TAG, "gate: allowed — pulling categories")
        _state.update { it.copy(authState = SupplierFormsAuthState.Allowed) }
        loadCategories()
    }

    /** Re-entry hook: signing in on the login page pushed over the gate. */
    fun recheckGate() {
        if (_state.value.authState == SupplierFormsAuthState.Allowed) return
        resolveGate()
    }

    /* ─── Categories ─── */

    /**
     * Public GET api/categories. Failure leaves the picker honestly empty
     * with a retry affordance — never a fabricated tree (web-faithful).
     */
    fun loadCategories() {
        if (_state.value.authState != SupplierFormsAuthState.Allowed) return
        if (_state.value.categoriesLoading) return
        _state.update { it.copy(categoriesLoading = true) }
        viewModelScope.launch {
            try {
                val base = resolveBase()
                val response = ApiClient.supplierFormsApi(base).categories()
                val body = response.body()
                val options = if (response.isSuccessful && body?.success == true) {
                    flattenCategories(body.data)
                } else {
                    Log.w(TAG, "categories http=${response.code()} — picker stays empty")
                    emptyList()
                }
                _state.update { it.copy(categories = options, categoriesLoading = false) }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                Log.w(TAG, "categories fetch failed: ${e.message}")
                _state.update { it.copy(categories = emptyList(), categoriesLoading = false) }
            }
        }
    }

    /** Depth-first flatten: each node becomes one option carrying its own id. */
    private fun flattenCategories(
        nodes: List<SupplierFormsCategoryNode>,
        prefix: String = "",
    ): List<SupplierFormsCategoryOption> = nodes.flatMap { node ->
        val label = if (prefix.isEmpty()) node.name else "$prefix › ${node.name}"
        listOf(SupplierFormsCategoryOption(id = node.id, label = label)) +
            flattenCategories(node.children, label)
    }

    /* ─── Field setters — one per editable field, family StateFlow idiom ─── */

    fun setName(value: String) = patchForm { it.copy(name = value) }
    fun setBrand(value: String) = patchForm { it.copy(brand = value) }
    fun setSku(value: String) = patchForm { it.copy(sku = value) }
    fun setDescription(value: String) = patchForm { it.copy(description = value) }
    fun setUnit(value: String) = patchForm { it.copy(unit = value) }
    fun setBundleSize(value: String) = patchForm { it.copy(bundleSize = value) }
    fun setWeightKg(value: String) = patchForm { it.copy(weightKg = value) }
    fun setMoq(value: String) = patchForm { it.copy(moq = value) }
    fun setMaxOrderQty(value: String) = patchForm { it.copy(maxOrderQty = value) }
    fun setBasePrice(value: String) = patchForm { it.copy(basePrice = value) }
    fun setStockQuantity(value: String) = patchForm { it.copy(stockQuantity = value) }
    fun setStockAlertThreshold(value: String) = patchForm { it.copy(stockAlertThreshold = value) }
    fun setIsCustomizable(value: Boolean) = patchForm { it.copy(isCustomizable = value) }

    fun selectCategory(id: String) {
        val label = _state.value.categories.firstOrNull { it.id == id }?.label.orEmpty()
        patchForm { it.copy(categoryId = id, categoryLabel = label) }
    }

    private fun patchForm(patch: (SupplierFormsFormFields) -> SupplierFormsFormFields) {
        // Web handleFormChange: every edit clears the banner error (the
        // inline field issues stay until the next submit, same as the web).
        _state.update { it.copy(form = patch(it.form), error = null) }
    }

    /* ─── Tier / variant row editors ─── */

    fun updateTier(index: Int, transform: (SupplierFormsTierRow) -> SupplierFormsTierRow) =
        _state.update { s ->
            s.copy(tierRows = s.tierRows.mapIndexed { i, row -> if (i == index) transform(row) else row })
        }

    fun addTier() = _state.update { it.copy(tierRows = it.tierRows + SupplierFormsTierRow()) }

    fun removeTier(index: Int) =
        _state.update { s -> s.copy(tierRows = s.tierRows.filterIndexed { i, _ -> i != index }) }

    fun updateVariant(index: Int, transform: (SupplierFormsVariantRow) -> SupplierFormsVariantRow) =
        _state.update { s ->
            s.copy(variantRows = s.variantRows.mapIndexed { i, row -> if (i == index) transform(row) else row })
        }

    fun addVariant() = _state.update { it.copy(variantRows = it.variantRows + SupplierFormsVariantRow()) }

    fun removeVariant(index: Int) =
        _state.update { s -> s.copy(variantRows = s.variantRows.filterIndexed { i, _ -> i != index }) }

    /* ─── Images: pick → validate → sequential multipart upload ─── */

    /**
     * Picker callback: uri == null means the user cancelled. Otherwise the
     * pick is validated (t270 KYC rules: 8MB via ContentResolver, jpg/png/webp)
     * and appended as an uploading row that the queue uploads in order.
     */
    fun onImagePicked(uri: Uri?) {
        if (uri == null) return
        viewModelScope.launch {
            val inspected = withContext(Dispatchers.IO) { inspectImage(uri) }
            inspected.fold(
                onSuccess = { pick ->
                    val row = SupplierFormsImageRow(
                        id = nextImageRowId++,
                        localUri = pick.uri,
                        displayName = pick.displayName,
                        mime = pick.mime,
                    )
                    _state.update { it.copy(imageRows = it.imageRows + row, error = null) }
                    pumpUploadQueue()
                },
                onFailure = { e ->
                    _state.update {
                        it.copy(error = e.message?.takeIf(String::isNotBlank) ?: UNEXPECTED_ERROR)
                    }
                },
            )
        }
    }

    fun removeImageRow(rowId: Long) =
        _state.update { s -> s.copy(imageRows = s.imageRows.filterNot { it.id == rowId }) }

    /** One-at-a-time worker: uploads rows in pick order until none are pending. */
    private fun pumpUploadQueue() {
        if (uploadJob?.isActive == true) return
        uploadJob = viewModelScope.launch {
            while (true) {
                val pending = _state.value.imageRows
                    .firstOrNull { it.status == SupplierFormsImageStatus.UPLOADING } ?: break
                uploadRow(pending)
            }
        }
    }

    private suspend fun uploadRow(row: SupplierFormsImageRow) {
        try {
            val base = resolveBase()
            val bytes = withContext(Dispatchers.IO) { readImageBytes(row) }
            Log.i(TAG, "product-media upload start row=${row.id}")
            val response = ApiClient.supplierFormsApi(base).uploadProductMedia(
                file = MultipartBody.Part.createFormData(
                    name = "file",
                    filename = imageFileName(row),
                    body = bytes.toRequestBody(imageMime(row).toMediaTypeOrNull()),
                ),
            )
            if (!response.isSuccessful) {
                val message = parseSupplierFormsError(response.errorBody()).error
                    .takeIf(String::isNotBlank)
                    ?: "Image upload failed (HTTP ${response.code()})"
                Log.w(TAG, "product-media upload failed row=${row.id} http=${response.code()}")
                markRowError(row.id, message)
                return
            }
            val body = response.body()
            val path = body?.url?.takeIf(String::isNotBlank)
            if (body == null || !body.success || path == null) {
                markRowError(row.id, "Image upload failed")
                return
            }
            Log.i(TAG, "product-media upload ok row=${row.id}")
            markRowReady(row.id, path, base.trimEnd('/') + path)
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            Log.w(TAG, "product-media upload failed row=${row.id}: ${e.message}")
            markRowError(row.id, "Image upload failed — check your connection and retry.")
        }
    }

    private fun markRowReady(rowId: Long, remoteUrl: String, displayUrl: String) {
        _state.update { s ->
            s.copy(imageRows = s.imageRows.map { row ->
                if (row.id == rowId) {
                    row.copy(
                        status = SupplierFormsImageStatus.READY,
                        remoteUrl = remoteUrl,
                        displayUrl = displayUrl,
                        error = "",
                    )
                } else {
                    row
                }
            })
        }
    }

    private fun markRowError(rowId: Long, message: String) {
        _state.update { s ->
            s.copy(imageRows = s.imageRows.map { row ->
                if (row.id == rowId) {
                    row.copy(status = SupplierFormsImageStatus.ERROR, error = message)
                } else {
                    row
                }
            })
        }
    }

    private data class SupplierFormsPickedImage(val uri: String, val displayName: String, val mime: String)

    /** Size + MIME + display name of the picked content Uri (t270 KYC mirror, IO). */
    private fun inspectImage(uri: Uri): Result<SupplierFormsPickedImage> = runCatching {
        val resolver = appContext.contentResolver
        val size = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L
        if (size > MAX_IMAGE_BYTES) error("Image too large (max 8MB)")
        val mime = resolver.getType(uri) ?: ""
        if (mime.isNotBlank() && mime !in ACCEPTED_IMAGE_MIME_TYPES) {
            // The web input filters to jpg/png/webp via accept=; GetContent
            // cannot, so the server's own rejection line is surfaced here.
            error("Only JPG, PNG, or WebP images are accepted")
        }
        var displayName = ""
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) displayName = cursor.getString(0) ?: ""
        }
        SupplierFormsPickedImage(uri = uri.toString(), displayName = displayName, mime = mime)
    }

    /** The picked image bytes (IO) — honest failure when the Uri is gone. */
    private suspend fun readImageBytes(row: SupplierFormsImageRow): ByteArray =
        withContext(Dispatchers.IO) {
            val read = runCatching {
                appContext.contentResolver.openInputStream(Uri.parse(row.localUri))?.use { it.readBytes() }
            }
            read.getOrNull() ?: throw IllegalStateException("Could not read the selected image")
        }

    /** Sensible multipart filename: provider name, or a generic image name with ext. */
    private fun imageFileName(row: SupplierFormsImageRow): String {
        val base = row.displayName.substringAfterLast('/').trim().ifBlank { "product-image" }
        return if (base.contains('.')) base else "$base.${imageExtension(row)}"
    }

    private fun imageExtension(row: SupplierFormsImageRow): String = when (row.mime) {
        "image/png" -> "png"
        "image/webp" -> "webp"
        else -> "jpg"
    }

    /** Part content type — drives the server-side type + magic-byte check. */
    private fun imageMime(row: SupplierFormsImageRow): String = when {
        row.mime in ACCEPTED_IMAGE_MIME_TYPES -> row.mime
        else -> when (imageFileName(row).substringAfterLast('.', "").lowercase()) {
            "png" -> "image/png"
            "webp" -> "image/webp"
            "jpg", "jpeg" -> "image/jpeg"
            else -> "application/octet-stream"
        }
    }

    /* ─── Submit: mirror every Zod rule, then the real POST ─── */

    /**
     * Submit chain: uploading-images block → exact client-side contract validation
     * (field rules first, then the tier superRefine — refinements only run
     * on an otherwise-valid payload) → the real POST. Nothing navigates or
     * succeeds on anything but a real 201.
     */
    fun submit() {
        val s = _state.value
        if (s.submitting) return
        if (s.authState != SupplierFormsAuthState.Allowed) return

        if (s.imageRows.any { it.status == SupplierFormsImageStatus.UPLOADING }) {
            _state.update { it.copy(error = "Wait for all image uploads to finish before publishing.") }
            return
        }

        val issues = validateSupplierListingForm(s)
        if (issues.isNotEmpty()) {
            Log.i(TAG, "submit blocked by client validation: ${issues.values.first()}")
            _state.update { it.copy(error = issues.values.first(), fieldIssues = issues) }
            return
        }

        val payload = buildSupplierListingPayload(s)
        Log.i(TAG, "create product submit unit=${payload.unit} tiers=${payload.priceTiers.size} variants=${payload.variants.size} images=${payload.images.size}")
        _state.update { it.copy(submitting = true, error = null, fieldIssues = emptyMap()) }
        viewModelScope.launch {
            try {
                val base = resolveBase()
                val response = ApiClient.supplierFormsApi(base).createProduct(payload)
                if (response.code() == 401) {
                    // The session died between the gate and the submit — the
                    // authenticator's refresh chain already ran and failed.
                    Log.i(TAG, "create product 401 — back to the signedOut gate")
                    _state.update { it.copy(submitting = false, authState = SupplierFormsAuthState.SignedOut) }
                    return@launch
                }
                if (!response.isSuccessful) {
                    val err = parseSupplierFormsError(response.errorBody())
                    val message = err.error.takeIf(String::isNotBlank)
                        ?: "Product creation failed (HTTP ${response.code()})"
                    Log.w(TAG, "create product failed http=${response.code()} — ${message.take(120)}")
                    _state.update {
                        it.copy(
                            submitting = false,
                            error = message,
                            fieldIssues = err.issues.mapValues { (_, msgs) -> msgs.firstOrNull().orEmpty() }
                                .filterValues(String::isNotEmpty),
                        )
                    }
                    return@launch
                }
                val body = response.body()
                if (body == null || !body.success) {
                    _state.update {
                        it.copy(submitting = false, error = "Product creation failed (HTTP ${response.code()})")
                    }
                    return@launch
                }
                Log.i(TAG, "create product ok id=${body.data?.id}")
                _state.update {
                    it.copy(
                        submitting = false,
                        success = SupplierFormsSuccess(
                            productId = body.data?.id.orEmpty(),
                            message = body.message.ifBlank { "Product created" },
                        ),
                    )
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                Log.w(TAG, "create product network failure: ${e.message}")
                _state.update {
                    it.copy(
                        submitting = false,
                        error = "Network error while creating the product. Check your connection and retry.",
                    )
                }
            }
        }
    }

    /* ─── Parsing helpers — the web's Number() semantics, kept honest ─── */

    private suspend fun resolveBase(): String =
        baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }

    private companion object {
        const val TAG = "ZylodSupplierCore"
        val MAX_IMAGE_BYTES: Long = 8L * 1024 * 1024
        val ACCEPTED_IMAGE_MIME_TYPES = setOf("image/jpeg", "image/png", "image/webp")
        const val UNEXPECTED_ERROR = "An unexpected error occurred. Please try again."
    }
}

/** Minimal session-user projection for the gate (userType only). */
@Serializable
private data class SupplierFormsSessionUser(val userType: String = "")
