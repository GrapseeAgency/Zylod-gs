package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.seller.OwnedStockScreen

data object InventoryManagementPageMeta : NativePageMeta() {
    override val pageId = "inventory-management"
    override val title = "ইনভেন্টরি ব্যবস্থাপনা"
    override val category = "Seller & Supplier"
    override val kind = NativePageKind.SUPPLIERS
    override val endpoint: String? = null
    override val summary = "অনুমোদিত বিক্রেতার SKU, গুদামের হিসাব ও নথিভুক্ত পুনঃভর্তি।"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = emptyList<com.zylod.wholesale.ui.pages.NativePageLink>()
}

@Composable
fun InventoryManagementScreen(onBack:(()->Unit)?,openPage:(pageId:String,query:String)->Unit,query:String) =
    OwnedStockScreen(onBack,openPage,query)
