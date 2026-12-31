package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.finance.CardsScreen as SharedCardsScreen

/** Registry entry for read-only card setup and historical references. */
data object CreditDebitCardsPageMeta : NativePageMeta() {
    override val pageId = "credit-debit-cards"
    override val title = "ক্রেডিট ও ডেবিট কার্ড"
    override val category = "Account & Profile"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "নিজের সংরক্ষিত কার্ডের রেকর্ড দেখুন। এগুলো দিয়ে পেমেন্ট করা যায় না।"
    override val tabHint = ""
    override val bullets = listOf(summary)
    override val related = listOf(
        NativePageLink("add-card", "Add Card"),
    )
}

/**
 * Delegation only — the shared [SharedCardsScreen] owns the rendering and
 * the wire calls; this file keeps the registry-facing signature (the
 * aliased import is what makes the delegation land on ui/finance, not on
 * this file's own same-named composable).
 */
@Composable
fun CreditDebitCardsScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    SharedCardsScreen(pageId = "credit-debit-cards", onBack = onBack, openPage = openPage, query = query)
}
