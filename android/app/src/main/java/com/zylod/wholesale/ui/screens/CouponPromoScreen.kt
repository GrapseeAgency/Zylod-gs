package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.commerce.CheckoutCapability
import com.zylod.wholesale.ui.commerce.CheckoutCapabilityScreen
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.pages.*

data object CouponPromoPageMeta : NativePageMeta() {
    override val pageId = "coupon-promo"
    override val title = "কুপন ও প্রোমো কোড"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = "api/coupons"
    override val summary = "Read actual availability; unsupported settlement is not applied."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("payment-terms","Payment terms"))
}
@Composable fun CouponPromoScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    val id=RouteQueryHelper.queryParam(query,"couponId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
    CheckoutCapabilityScreen(CheckoutCapability.COUPON,id,onBack,openPage)
}
