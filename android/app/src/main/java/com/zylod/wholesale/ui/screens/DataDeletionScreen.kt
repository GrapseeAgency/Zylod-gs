package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.legal.PublishedPolicyScreen
import com.zylod.wholesale.ui.legal.PolicyRoute
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object DataDeletionPageMeta : NativePageMeta() {
    override val pageId = "data-deletion"
    override val title = "Data Deletion"
    override val category = "Settings & App"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Read the current published policy and available account controls."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("app-settings", "App Settings"),
        NativePageLink("display-settings", "Display Settings"),
        NativePageLink("profile", "Profile"),
    )
}

@Suppress("UNUSED_PARAMETER")
@Composable
fun DataDeletionScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    if(query.trim().removePrefix("?")=="view=policy") PublishedPolicyScreen(PolicyRoute.DELETION, onBack, openPage) else com.zylod.wholesale.ui.account.PrivacyRequestScreen(onBack,openPage,"impact")
