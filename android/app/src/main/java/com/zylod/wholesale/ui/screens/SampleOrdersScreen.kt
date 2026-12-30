package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.samples.BuyerSamplesScreen

data object SampleOrdersPageMeta : NativePageMeta() {
    override val pageId = "sample-orders"
    override val title = "My samples"
    override val category = "Orders & Logistics"
    override val kind = NativePageKind.ORDERS
    override val endpoint: String? = "api/samples"
    override val summary = "Your supplier-coordinated sample requests and recorded purchase terms."
    override val tabHint = ""
    override val bullets = listOf("Sample requests are not paid orders or stock reservations.")
    override val related = listOf(NativePageLink("all-products", "Browse products"))
}

@Composable
fun SampleOrdersScreen(onBack: (() -> Unit)?,openPage: (pageId: String, query: String) -> Unit,query: String) {
    BuyerSamplesScreen(onBack,query,openPage)
}
