package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*

data object SellerDashboardPagePageMeta : NativePageMeta(){
    override val pageId="seller-dashboard-page"
    override val title="Seller dashboard"
    override val category="Seller tools"
    override val kind=NativePageKind.CONTENT
    override val endpoint="api/supplier/console"
    override val summary="Verified seller-owned records; booked goods and freight are not bank proceeds."
    override val tabHint=""
    override val bullets=listOf("Availability, order identity, stock thresholds and notices come from the selected account.")
    override val related=listOf(NativePageLink("inventory-management","Inventory"),NativePageLink("revenue-reports","Earnings"))
}
@Composable fun SellerDashboardPageScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    com.zylod.wholesale.ui.seller.SellerDashboardScreen(onBack,openPage,query)
}
