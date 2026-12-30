package com.zylod.wholesale.ui.deals

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.discovery.ScheduledKind
import com.zylod.wholesale.ui.discovery.ScheduledOffersScreen

/** Canonical offers tab. Do not revive historical cached deal prices while
 * the server says scheduled deals are paused. */
@Composable
fun DealsScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit) =
    ScheduledOffersScreen(ScheduledKind.FLASH, onBack, openPage)

data object DealsPageMeta : com.zylod.wholesale.ui.pages.NativePageMeta() {
    override val pageId = "deals"
    override val title = "Hot Deals"
    override val category = "Shopping & Products"
    override val kind = com.zylod.wholesale.ui.pages.NativePageKind.DEALS
    override val endpoint = "api/deals?type=all&page=1&limit=20"
    override val summary = "Server-confirmed scheduled deal availability."
    override val tabHint = "deals"
}
