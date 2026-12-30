package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.legal.MarketPolicyRoute
import com.zylod.wholesale.ui.legal.MarketplacePolicyScreen
import com.zylod.wholesale.ui.pages.*

data object WholesaleAgreementPageMeta : NativePageMeta() {
    override val pageId = "wholesale-agreement"
    override val title = "পাইকারি চুক্তি"
    override val category = "Legal & Policies"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/legal/wholesale_terms"
    override val summary = "Current published policy and applicable FAQs; no invented legal terms."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("help-center","Help center"))
}
@Composable fun WholesaleAgreementScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) =
    MarketplacePolicyScreen(MarketPolicyRoute.AGREEMENT,onBack,openPage)
