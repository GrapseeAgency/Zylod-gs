package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.legal.PublishedPolicyScreen
import com.zylod.wholesale.ui.legal.PolicyRoute
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object DataCollectionPageMeta : NativePageMeta() {
    override val pageId = "data-collection"
    override val title = "Data Collection"
    override val category = "Settings & App"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Read the current published policy and available account controls."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("privacy-policy", "Privacy Policy"),
    )
}

@Suppress("UNUSED_PARAMETER")
@Composable
fun DataCollectionScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) =
    PublishedPolicyScreen(PolicyRoute.COLLECTION, onBack, openPage)
