package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.CreditScoreScreen as SharedCreditScoreScreen
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Real native account capability; no historical credit row authorizes a facility. */
data object CreditScorePageMeta : NativePageMeta() {
    override val pageId = "credit-score"
    override val title = "Credit Score"
    override val category = "Dashboards & Analytics"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Online trade-credit status and verified availability"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("credit-limit", "Credit Limit"),
    )
}

/**
 * Delegation only — the shared [SharedCreditScoreScreen] owns the rendering
 * and the wire calls; this file keeps the registry-facing signature (the
 * aliased import is what makes the delegation land on ui/finance, not on
 * this file's own same-named composable).
 */
@Composable
fun CreditScoreScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    SharedCreditScoreScreen(pageId = "credit-score", onBack = onBack, openPage = openPage, query = query)
}
