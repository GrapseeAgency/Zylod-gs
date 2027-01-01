package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.seller.SellerListingsScreen

data object ProductListingsManagerPageMeta : NativePageMeta() {
    override val pageId = "product-listings-manager"
    override val title = "পণ্য তালিকা ব্যবস্থাপনা"
    override val category = "Seller & Supplier"
    override val kind = NativePageKind.SUPPLIERS
    override val endpoint: String? = null
    override val summary = "অনুমোদিত বিক্রেতার পণ্যের অবস্থা ও কার্যক্রম।"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = emptyList<com.zylod.wholesale.ui.pages.NativePageLink>()
}

@Composable
fun ProductListingsManagerScreen(onBack:(()->Unit)?,openPage:(pageId:String,query:String)->Unit,query:String) =
    SellerListingsScreen(onBack,openPage,query)
