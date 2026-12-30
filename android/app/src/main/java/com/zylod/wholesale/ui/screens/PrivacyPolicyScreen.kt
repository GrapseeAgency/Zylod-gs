package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.legal.PublishedPolicyScreen
import com.zylod.wholesale.ui.legal.PolicyRoute
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object PrivacyPolicyPageMeta : NativePageMeta() {
    override val pageId = "privacy-policy"
    override val title = "Privacy Policy"
    override val category = "Support & Help"
    override val kind = NativePageKind.LEGAL
    override val endpoint: String? = "api/legal/privacy_policy"
    override val summary = "Read the current published policy and available account controls."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("help-center", "Help Center"),
        NativePageLink("support-tickets", "Support Tickets"),
        NativePageLink("contact-us", "Contact Us"),
    )
}

@Suppress("UNUSED_PARAMETER")
@Composable
fun PrivacyPolicyScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    PublishedPolicyScreen(PolicyRoute.PRIVACY, onBack, openPage)
