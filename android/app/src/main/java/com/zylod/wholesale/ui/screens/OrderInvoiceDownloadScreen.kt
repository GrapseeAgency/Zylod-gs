package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.InvoiceDetailScreen as SharedInvoiceDetailScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Registry entry for the native commercial statement flow. */
data object OrderInvoiceDownloadPageMeta : NativePageMeta() {
    override val pageId = "order-invoice-download"
    override val title = "ইনভয়েস ডাউনলোড"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.ORDERS
    override val endpoint: String? = "api/orders/my-orders"
    override val summary = "নির্বাচিত অর্ডারের বাণিজ্যিক বিবরণী পিডিএফ হিসেবে সংরক্ষণ।"
    override val tabHint = ""
    override val bullets = listOf("বাণিজ্যিক বিবরণী; সংবিধিবদ্ধ ভ্যাট বা মূসক চালান নয়।")
    override val related = listOf(NativePageLink("order-invoice", "অর্ডারের ইনভয়েস"))
}

/**
 * Delegation only — the shared [SharedInvoiceDetailScreen] owns the
 * rendering and the wire calls; this file keeps the registry-facing
 * signature (the aliased import is what makes the delegation land on
 * ui/finance, not on this file's own same-named composable).
 */
@Composable
fun OrderInvoiceDownloadScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    SharedInvoiceDetailScreen(pageId = "order-invoice-download", onBack = onBack, openPage = openPage, query = query)
}
