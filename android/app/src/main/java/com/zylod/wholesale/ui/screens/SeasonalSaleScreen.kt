package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.discovery.DiscoveryMode
import com.zylod.wholesale.ui.discovery.DiscoveryScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object SeasonalSalePageMeta : NativePageMeta() {
    override val pageId = "seasonal-sale"
    override val title = "Seasonal Sale"
    override val category = "Marketing & Rewards"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = "api/products?seasonal=true"
    override val summary = "Browse the actual published catalog."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("coupons", "Coupons"),
        NativePageLink("vip-club", "VIP Club"),
        NativePageLink("referral-program", "Referral Program"),
    )
}

@Suppress("UNUSED_PARAMETER")
@Composable
fun SeasonalSaleScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    DiscoveryScreen(DiscoveryMode.SEASONAL, onBack, openPage, query)
