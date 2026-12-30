package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.legal.MarketPolicyRoute
import com.zylod.wholesale.ui.legal.MarketplacePolicyScreen
import com.zylod.wholesale.ui.pages.*

data object ShippingPolicyPageMeta : NativePageMeta() {
    override val pageId = "shipping-policy"
    override val title = "শিপিং নীতি"
    override val category = "Legal & Policies"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/legal/shipping_policy"
    override val summary = "Current published policy and applicable FAQs; no invented legal terms."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("help-center","Help center"))
}
@Composable fun ShippingPolicyScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) =
    MarketplacePolicyScreen(MarketPolicyRoute.SHIPPING,onBack,openPage)
