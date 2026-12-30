package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.commerce.CheckoutCapability
import com.zylod.wholesale.ui.commerce.CheckoutCapabilityScreen
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.pages.*

data object InstallmentPaymentPageMeta : NativePageMeta() {
    override val pageId = "installment-payment"
    override val title = "কিস্তিতে পেমেন্ট"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Read actual availability; unsupported settlement is not applied."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("payment-terms","Payment terms"))
}
@Composable fun InstallmentPaymentScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    val id=RouteQueryHelper.queryParam(query,"couponId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
    CheckoutCapabilityScreen(CheckoutCapability.INSTALLMENT,id,onBack,openPage)
}
