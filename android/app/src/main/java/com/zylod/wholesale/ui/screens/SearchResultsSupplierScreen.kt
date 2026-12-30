package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.discovery.DiscoveryMode
import com.zylod.wholesale.ui.discovery.DiscoveryScreen
import com.zylod.wholesale.ui.pages.*

data object SearchResultsSupplierPageMeta : NativePageMeta() {
    override val pageId = "search-results-supplier"
    override val title = "Search Results Supplier"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.SUPPLIERS
    override val endpoint: String? = "api/suppliers"
    override val summary = "Search actual supplier directory matches."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("search-results", "Search Results"),
        NativePageLink("category-browser", "Category Browser"),
        NativePageLink("all-products", "All Products"),
    )
}

@Composable
fun SearchResultsSupplierScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    DiscoveryScreen(DiscoveryMode.SUPPLIERS, onBack, openPage, query, supplierResults = true)
