package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Alias deliberately shares the real camera/manual/photo scanner. */
data object QrScannerPageMeta : NativePageMeta() {
    override val pageId = "qr-scanner"
    override val title = "QR Scanner"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = "api/search/barcode"
    override val summary = "Scan an actual QR product code or enter the exact code."
    override val tabHint = "home"
    override val bullets = BarcodeScannerPageMeta.bullets
    override val related = listOf(NativePageLink("search-home", "Search products"))
}

@Composable
fun QrScannerScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    SharedBarcodeScannerScreen("QR & barcode scanner", onBack, openPage)
}
