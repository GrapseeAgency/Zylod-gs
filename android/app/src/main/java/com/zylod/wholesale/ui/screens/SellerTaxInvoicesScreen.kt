package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.InvoicesScreen as SharedInvoicesScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Registry entry for the native commercial statement flow. */
data object SellerTaxInvoicesPageMeta : NativePageMeta() {
    override val pageId = "seller-tax-invoices"
    override val title = "সরবরাহকারীর চালান"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "নিজের চালানের বিবরণী; পুরো অর্ডারের পরিশোধ সরবরাহকারীর পাওনা নয়।"
    override val tabHint = ""
    override val bullets = listOf("বাণিজ্যিক বিবরণী; সংবিধিবদ্ধ ভ্যাট বা মূসক চালান নয়।")
    override val related = listOf(NativePageLink("order-invoice", "অর্ডারের ইনভয়েস"))
}

/**
 * Delegation only — the shared [SharedInvoicesScreen] owns the rendering
 * and the wire calls; this file keeps the registry-facing signature (the
 * aliased import is what makes the delegation land on ui/finance, not on
 * this file's own same-named composable).
 */
@Composable
fun SellerTaxInvoicesScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    SharedInvoicesScreen(pageId = "seller-tax-invoices", onBack = onBack, openPage = openPage, query = query)
}
