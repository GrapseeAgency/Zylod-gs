package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object SellerOrdersPageMeta : NativePageMeta() {
    override val pageId="seller-orders"
    override val title="Seller orders"
    override val category="Orders & Logistics"
    override val kind=NativePageKind.ORDERS
    override val endpoint:String?=null
    override val summary="Your supplier shipments, recorded purchase units and packing details."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=emptyList<NativePageLink>()
}

@Composable
fun SellerOrdersScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    com.zylod.wholesale.ui.suppliercore.SupplierOrdersScreen("seller-orders",onBack,openPage,query)
}
