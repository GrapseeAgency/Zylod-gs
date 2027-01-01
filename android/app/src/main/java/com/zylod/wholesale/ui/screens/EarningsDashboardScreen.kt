package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.SellerEvidenceScreen
import com.zylod.wholesale.ui.pages.*

data object EarningsDashboardPageMeta : NativePageMeta() {
    override val pageId = "earnings-dashboard"
    override val title = "আয়ের ড্যাশবোর্ড"
    override val category = "সরবরাহকারীর হিসাব"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = "api/finance/earnings"
    override val summary = "ঢাকার সময়সীমায় বিক্রয় ও পোস্ট হওয়া অর্থ পৃথক।"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("seller-payouts","বিক্রেতার পেআউট"))
}
@Composable fun EarningsDashboardScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    SellerEvidenceScreen(false,onBack,openPage,query)
}
