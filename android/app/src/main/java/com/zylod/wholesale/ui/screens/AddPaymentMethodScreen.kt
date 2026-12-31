package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Ordinary checkout choices and saved references are distinct from enrollment. */
data object AddPaymentMethodPageMeta : NativePageMeta() {
    override val pageId = "add-payment-method"
    override val title = "Add Payment Method"
    override val category = "Account & Profile"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "The server validates the Bangladeshi mobile format — an invalid number is refused with the real reason."
    override val tabHint = ""
    override val bullets = listOf(
        "Add Payment Method",
        "Debit / Credit / Corporate Card",
        "Mobile Financial Services",
        "Corporate Bank Account / L/C",
    )
    override val related = listOf(
        NativePageLink("payment-method", "Payment Method"),
    )
}

/** Account-verified checkout choices and distinct masked saved references. */
@Composable
fun AddPaymentMethodScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    com.zylod.wholesale.ui.paychoice.OrdinaryPaymentScreen(refs=true,onBack=onBack,open=openPage)
}
