package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.SellerEvidenceScreen
import com.zylod.wholesale.ui.pages.*

data object CommissionHistoryPageMeta : NativePageMeta() {
    override val pageId = "commission-history"
    override val title = "কমিশনের ইতিহাস"
    override val category = "সরবরাহকারীর হিসাব"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = "api/finance/commissions"
    override val summary = "নিজস্ব অর্ডারের নিষ্পত্তি; কমিশনের অঙ্ক কল্পিত নয়।"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("transaction-history","লেনদেনের ইতিহাস"))
}
@Composable fun CommissionHistoryScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    SellerEvidenceScreen(true,onBack,openPage,query)
}
