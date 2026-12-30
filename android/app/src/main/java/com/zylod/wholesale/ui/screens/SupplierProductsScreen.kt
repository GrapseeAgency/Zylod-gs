package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.suppliercore.SupplierProductsScreen as SharedSupplierProductsScreen

/**
 * t233 — NATIVE Kotlin screen for the SPA pageId "supplier-products"
 * (src/lib/page-loader.ts registry entry, now owned by Compose — the
 * WebView is fallback-only for unregistered ids).
 *
 * Live data: GET api/suppliers?limit=20 through NativePageRepository, cached on-device for offline.
"Supplier Products — the seller and supplier toolchain on the Zylod marketplace. Content streams live from the Zylod API and renders through the shared native page model."
 *
 * t267 — the curated-metadata body is GONE: this pageId is now owned by the
 * typed ui/suppliercore implementation. The body is a thin delegation to
 * the shared supplier-products screen (pageId-keyed so it keeps its own
 * ViewModel) — the REAL GET api/supplier/products book: the pagination
 * stats strip, the status chips and one card per product. The meta object
 * below and the NativePageRegistry composable signature are unchanged.
 */
data object SupplierProductsPageMeta : NativePageMeta() {
    override val pageId = "supplier-products"
    override val title = "Supplier Products"
    override val category = "Seller & Supplier"
    override val kind = NativePageKind.SUPPLIERS
    override val endpoint: String? = "api/suppliers?limit=20"
    override val summary = "Supplier Products — the seller and supplier toolchain on the Zylod marketplace. Content streams live from the Zylod API and renders through the shared native page model."
    override val tabHint = ""
    override val bullets = listOf(
        "Live supplier directory fetched from api/suppliers?limit=20 — the same call the web page makes.",
        "Rows render real company name, location, verification badge and product count.",
        "Offline: the last-saved directory renders first — never a white screen.",
    )
    override val related = listOf(
        NativePageLink("seller-dashboard", "Seller Dashboard"),
        NativePageLink("supplier-center", "Supplier Center"),
        NativePageLink("product-upload", "Product Upload"),
    )
}

/**
 * Delegation only — the shared [SharedSupplierProductsScreen] owns the
 * rendering and the wire calls; this file keeps the registry-facing
 * signature (the aliased import is what makes the delegation land on
 * ui/suppliercore, not on this file's own same-named composable).
 */
@Composable
fun SupplierProductsScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    val profileId=RouteQueryHelper.queryParam(query,"supplierId")
    if(profileId.isNotBlank())PublicSupplierCatalog(false,profileId,onBack,openPage)
    else SharedSupplierProductsScreen(pageId = "supplier-products", onBack = onBack, openPage = openPage, query = query)
}
