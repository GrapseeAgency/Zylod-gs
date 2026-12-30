package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.shipping.ShippingJourneyScreen

/** 045 is a scoped buyer destination selector; it never changes the account default. */
data object ShippingAddressPageMeta : NativePageMeta() {
    override val pageId = "shipping-address"
    override val title = "Shipping Address"
    override val category = "Orders & Logistics"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Shipping Address"
    override val tabHint = ""
    override val bullets = listOf(
        "Shipping Address",
        "Select Address",
    )
    override val related = listOf(
        NativePageLink("add-address", "Add Address"),
        NativePageLink("edit-address", "Edit Address"),
        NativePageLink("delivery-method", "Delivery Method"),
    )
}

@Composable
fun ShippingAddressScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    ShippingJourneyScreen(methods=false,onBack=onBack,open=openPage,query=query)
}
