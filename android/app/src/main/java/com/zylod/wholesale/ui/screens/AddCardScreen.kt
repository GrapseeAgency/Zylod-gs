package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.finance.AddCardScreen as SharedAddCardScreen

/** Registry entry for read-only card setup and historical references. */
data object AddCardPageMeta : NativePageMeta() {
    override val pageId = "add-card"
    override val title = "কার্ড যোগ করুন"
    override val category = "Zylod Marketplace"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "নিরাপদ প্রদানকারী না থাকলে নতুন কার্ড যোগ করা যাবে না।"
    override val tabHint = ""
    override val bullets = listOf(summary)
    override val related = listOf(
        NativePageLink("credit-debit-cards", "Credit Debit Cards"),
    )
}

/**
 * Delegation only — the shared [SharedAddCardScreen] owns the rendering
 * and the wire calls; this file keeps the registry-facing signature (the
 * aliased import is what makes the delegation land on ui/finance, not on
 * this file's own same-named composable).
 */
@Composable
fun AddCardScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    SharedAddCardScreen(pageId = "add-card", onBack = onBack, openPage = openPage, query = query)
}
