package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.discovery.DiscoveryMode
import com.zylod.wholesale.ui.discovery.DiscoveryScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object BrandShowcasePageMeta : NativePageMeta() {
    override val pageId = "brand-showcase"
    override val title = "Brand Showcase"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = "api/brands"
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
fun BrandShowcaseScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    DiscoveryScreen(DiscoveryMode.BRAND, onBack, openPage, query)
