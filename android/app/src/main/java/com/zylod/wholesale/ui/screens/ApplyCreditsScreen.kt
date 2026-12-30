package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.commerce.CheckoutCapability
import com.zylod.wholesale.ui.commerce.CheckoutCapabilityScreen
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.pages.*

data object ApplyCreditsPageMeta : NativePageMeta() {
    override val pageId = "apply-credits"
    override val title = "ক্রেডিট ব্যবহার"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = "api/credits/limit"
    override val summary = "Read actual availability; unsupported settlement is not applied."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("payment-terms","Payment terms"))
}
@Composable fun ApplyCreditsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    val id=RouteQueryHelper.queryParam(query,"couponId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
    CheckoutCapabilityScreen(CheckoutCapability.CREDIT,id,onBack,openPage)
}
