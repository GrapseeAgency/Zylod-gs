package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*

data object WholesalePricingPageMeta : NativePageMeta() {
    override val pageId = "wholesale-pricing"
    override val title = "পরিমাণ দিয়ে মূল্য পর্যালোচনা"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/products/{id}/bulk-pricing"
    override val summary = "Review exact server merchandise quote for product, variant and quantity."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("bulk-pricing","Bulk pricing"),NativePageLink("product-detail","Product detail"))
}
@Composable fun WholesalePricingScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=NativeQuantityPricingScreen(true,onBack,openPage,query)
