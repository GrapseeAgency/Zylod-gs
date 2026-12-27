package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Legacy route alias; no second, placeholder scanner experience. */
data object ScanBarcodePageMeta : NativePageMeta() {
    override val pageId = "scan-barcode"
    override val title = "Scan Barcode"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = "api/search/barcode"
    override val summary = BarcodeScannerPageMeta.summary
    override val tabHint = "home"
    override val bullets = BarcodeScannerPageMeta.bullets
    override val related = listOf(NativePageLink("search-home", "Search products"))
}

@Composable
fun ScanBarcodeScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    SharedBarcodeScannerScreen("Barcode & QR scanner", onBack, openPage)
}
