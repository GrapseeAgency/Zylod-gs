package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.discovery.DiscoveryMode
import com.zylod.wholesale.ui.discovery.DiscoveryScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object TrendingProductsPageMeta : NativePageMeta() {
    override val pageId = "trending-products"
    override val title = "Trending Products"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = "api/products?sortBy=soldCount&sortOrder=desc"
    override val summary = "Browse the actual published catalog."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("all-products", "All Products"),
        NativePageLink("flash-deals", "Flash Deals"),
        NativePageLink("category-browser", "Category Browser"),
    )
}


@Suppress("UNUSED_PARAMETER")
@Composable
fun TrendingProductsScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    DiscoveryScreen(DiscoveryMode.TRENDING, onBack, openPage, query)
