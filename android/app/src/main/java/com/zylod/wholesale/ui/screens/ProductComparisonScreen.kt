package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.compare.NativeCompareScreen
import com.zylod.wholesale.ui.pages.*

data object ProductComparisonPageMeta : NativePageMeta() {
    override val pageId = "product-comparison"
    override val title = "Product Comparison"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = "api/products/compare"
    override val summary = "Compare actual selected products, recorded purchase terms and supplier specifications."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("all-products", "All Products"),
        NativePageLink("flash-deals", "Flash Deals"),
        NativePageLink("category-browser", "Category Browser"),
    )
}

@Composable
fun ProductComparisonScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    NativeCompareScreen(false, onBack, openPage, query)
