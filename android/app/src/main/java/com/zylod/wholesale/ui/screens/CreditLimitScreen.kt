package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.CreditLimitScreen as SharedCreditLimitScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Real native account capability; no historical credit row authorizes a facility. */
data object CreditLimitPageMeta : NativePageMeta() {
    override val pageId = "credit-limit"
    override val title = "Credit Limit"
    override val category = "Account & Profile"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Online trade-credit status and verified availability"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("credit-score", "Credit Score"),
    )
}

/**
 * Delegation only — the shared [SharedCreditLimitScreen] owns the rendering
 * and the wire calls; this file keeps the registry-facing signature (the
 * aliased import is what makes the delegation land on ui/finance, not on
 * this file's own same-named composable).
 */
@Composable
fun CreditLimitScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    SharedCreditLimitScreen(pageId = "credit-limit", onBack = onBack, openPage = openPage, query = query)
}
