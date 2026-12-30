package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.discovery.DiscoveryMode
import com.zylod.wholesale.ui.discovery.DiscoveryScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object NewArrivalsPageMeta : NativePageMeta() {
    override val pageId = "new-arrivals"
    override val title = "New Arrivals"
    override val category = "Zylod Marketplace"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = "api/products?sortBy=createdAt&sortOrder=desc"
    override val summary = "Browse the actual published catalog."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("home", "Home"),
        NativePageLink("category-browser", "Category Browser"),
        NativePageLink("help-center", "Help Center"),
    )
}


@Suppress("UNUSED_PARAMETER")
@Composable
fun NewArrivalsScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    DiscoveryScreen(DiscoveryMode.NEW, onBack, openPage, query)
