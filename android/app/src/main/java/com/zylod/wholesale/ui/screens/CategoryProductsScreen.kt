package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.catalog.CatalogBrowseScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object CategoryProductsPageMeta : NativePageMeta() {
    override val pageId = "category-products"
    override val title = "Category Products"
    override val category = "Shopping & Products"
    // t280 4-b#1 (P0): this was kind=CATEGORIES + endpoint=api/categories —
    // buildEndpoint only folds the `category=` query param on PRODUCTS metas,
    // so the Home category tile and the Categories tab's row (both navigate
    // here WITH category=<slug>) re-rendered the category LIST with the param
    // silently dropped — the core browse flow was a dead-end loop (a category
    // tile could never show that category's products). PRODUCTS + the
    // products endpoint folds the slug exactly like the web's
    // category-products-page (route: /api/products?category=<slug>).
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = "api/products?limit=20&page=1"
    override val summary = "Category Products — product discovery and buying on the Zylod marketplace. Content streams live from the Zylod API and renders through the shared native page model."
    override val tabHint = ""
    override val bullets = listOf(
        "Live paginated public catalog with the requested category or search filters.",
        "Exact minimum-order price, purchasing unit, bundle, variant and stock terms from the actual catalog.",
        "Offline: only the matching query and server snapshot is used; no unrelated cached category.",
    )
    override val related = listOf(
        NativePageLink("all-products", "All Products"),
        NativePageLink("flash-deals", "Flash Deals"),
        NativePageLink("category-browser", "Category Browser"),
    )
}


@Composable
fun CategoryProductsScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    CatalogBrowseScreen(categoryRequired = true, routeQuery = query, onBack = onBack, openPage = openPage)
}
