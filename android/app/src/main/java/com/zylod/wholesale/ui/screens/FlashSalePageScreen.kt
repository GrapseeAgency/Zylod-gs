package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.discovery.ScheduledKind
import com.zylod.wholesale.ui.discovery.ScheduledOffersScreen
import com.zylod.wholesale.ui.pages.*

data object FlashSalePagePageMeta : NativePageMeta() {
    override val pageId = "flash-sale-page"
    override val title = "Flash Sale Page"
    override val category = "Marketing & Rewards"
    override val kind = NativePageKind.DEALS
    override val endpoint: String? = "api/deals?type=all&limit=20"
    override val summary = "Read the current scheduled offer program status."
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
fun FlashSalePageScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    ScheduledOffersScreen(ScheduledKind.FLASH_DETAIL, onBack, openPage)
