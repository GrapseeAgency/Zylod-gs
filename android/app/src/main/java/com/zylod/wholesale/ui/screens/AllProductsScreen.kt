package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.catalog.CatalogBrowseScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object AllProductsPageMeta : NativePageMeta() {
    override val pageId = "all-products"
    override val title = "All Products"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = "api/products?limit=20&page=1"
    override val summary = "All Products — product discovery and buying on the Zylod marketplace. Content streams live from the Zylod API and renders through the shared native page model."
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
fun AllProductsScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    CatalogBrowseScreen(categoryRequired = false, routeQuery = query, onBack = onBack, openPage = openPage)
}
