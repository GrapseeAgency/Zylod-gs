package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.legal.PublishedPolicyScreen
import com.zylod.wholesale.ui.legal.PolicyRoute
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object TermsHistoryPageMeta : NativePageMeta() {
    override val pageId = "terms-history"
    override val title = "Terms History"
    override val category = "Support & Help"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Read the current published policy and available account controls."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("terms-of-service", "Terms Of Service"),
    )
}

@Suppress("UNUSED_PARAMETER")
@Composable
fun TermsHistoryScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    PublishedPolicyScreen(PolicyRoute.HISTORY, onBack, openPage)
