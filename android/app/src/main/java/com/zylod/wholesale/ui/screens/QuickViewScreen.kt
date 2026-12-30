package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.nav.RouteOwnership
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pdp.ProductMediaRoute

data object QuickViewPageMeta : NativePageMeta() {
    override val pageId = "quick-view"
    override val title = "ভিডিও ও মিডিয়া"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null // exact GET /api/products/{id}, no generic listing
    override val summary = "Selected product's actual images and uploaded video references."
    override val tabHint = ""
}

@Composable
fun QuickViewScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    val id=RouteOwnership.queryParam(query,"productId").ifBlank { RouteOwnership.queryParam(query,"id") }
    ProductMediaRoute(id,onBack={if(onBack!=null)onBack() else openPage("all-products","")},
        onBrowse={openPage("all-products","")})
}
