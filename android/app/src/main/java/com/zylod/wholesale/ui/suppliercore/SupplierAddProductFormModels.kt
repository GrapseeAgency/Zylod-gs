package com.zylod.wholesale.ui.suppliercore

data class SupplierAddProductFormUiState(
    val authState: SupplierFormsAuthState = SupplierFormsAuthState.Checking,
    val categories: List<SupplierFormsCategoryOption> = emptyList(),
    val categoriesLoading: Boolean = false,
    val form: SupplierFormsFormFields = SupplierFormsFormFields(),
    val imageRows: List<SupplierFormsImageRow> = emptyList(),
    val tierRows: List<SupplierFormsTierRow> = listOf(SupplierFormsTierRow()),
    val variantRows: List<SupplierFormsVariantRow> = emptyList(),
    val submitting: Boolean = false,
    val error: String? = null,
    /** First message per wire field (dot-path keys — server issues land verbatim). */
    val fieldIssues: Map<String, String> = emptyMap(),
    /** Set ONLY on a real 201 — replaces the form with the success panel. */
    val success: SupplierFormsSuccess? = null,
)

/** AccountGate states (Checking never lingers — native reads the session synchronously). */
sealed interface SupplierFormsAuthState {
    data object Checking : SupplierFormsAuthState
    data object SignedOut : SupplierFormsAuthState
    data class NotSupplier(val userType: String) : SupplierFormsAuthState
    data object Allowed : SupplierFormsAuthState
}

/** One flattened category picker option ("Root" / "Root › Child" + the node's own id). */
data class SupplierFormsCategoryOption(val id: String, val label: String)

/**
 * The form fields — one immutable snapshot mirroring web EMPTY_PRODUCT_FORM
 * defaults (unit "pcs", everything else ""), plus the category display label
 * the picker needs. Plain honest stateful UI: never cached, never seeded.
 */
@kotlinx.serialization.Serializable
data class SupplierFormsFormFields(
    val name: String = "",
    val categoryId: String = "",
    val categoryLabel: String = "",
    val brand: String = "",
    val sku: String = "",
    val description: String = "",
    val unit: String = "pcs",
    /** Empty string = plain single units (products.bundleSize null). */
    val bundleSize: String = "",
    /** Empty string = un-quoted weight (products.weightKg null). */
    val weightKg: String = "",
    val moq: String = "",
    val maxOrderQty: String = "",
    val basePrice: String = "",
    val stockQuantity: String = "",
    /** Empty string = platform default threshold. */
    val stockAlertThreshold: String = "",
    val isCustomizable: Boolean = false,
)

/** One product image row: picked → uploading → ready(server path) | error. */
data class SupplierFormsImageRow(
    val id: Long,
    val localUri: String,
    val displayName: String,
    val mime: String,
    val status: SupplierFormsImageStatus = SupplierFormsImageStatus.UPLOADING,
    /** The returned /uploads/products path — rides the payload verbatim. */
    val remoteUrl: String = "",
    /** base + remoteUrl — the full URL Coil renders for ready rows. */
    val displayUrl: String = "",
    val error: String = "",
)

enum class SupplierFormsImageStatus { UPLOADING, READY, ERROR }

/** One wholesale tier row — "" max = open-ended (null on the wire). */
@kotlinx.serialization.Serializable
data class SupplierFormsTierRow(
    val minQty: String = "",
    val maxQty: String = "",
    val pricePerUnit: String = "",
)

/** One variant row — "" price override = no override (null on the wire). */
@kotlinx.serialization.Serializable
data class SupplierFormsVariantRow(
    val variantName: String = "",
    val variantValue: String = "",
    val sku: String = "",
    val stockQuantity: String = "",
    val priceOverride: String = "",
)

/** Real 201 outcome — productId + the server's own message. */
data class SupplierFormsSuccess(val productId: String, val message: String)

/** Unit dropdown pairs — wire value + the contract's friendly label. */
internal val SUPPLIER_FORM_UNIT_OPTIONS = listOf(
    "pcs" to "Pieces (pcs)",
    "dozen" to "Dozen",
    "kg" to "Kilograms (kg)",
    "carton" to "Carton",
    "box" to "Box",
    "set" to "Set",
    "bundle" to "Bundle (units per bundle)",
)

/** Explicit commercial pack contents are separate from the purchase quantity. */
internal const val SUPPLIER_FORM_BUNDLE_HINT =
    "Leave empty or enter 1 for plain units. Enter the actual contents (at least 1, up to two decimal places) for a commercial pack."
