package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.auth.ContactVerificationScreen
import com.zylod.wholesale.ui.auth.VerificationChannel
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object EmailVerificationPageMeta : NativePageMeta() {
    override val pageId = "email-verification"
    override val title = "Email Verification"
    override val category = "Account & Profile"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Confirm the current account's email contact."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("help-center", "Help Center"),
    )
}


/** Dedicated native owner; query arguments never carry the contact to verify. */
@Suppress("UNUSED_PARAMETER")
@Composable
fun EmailVerificationScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) = ContactVerificationScreen(VerificationChannel.EMAIL, onBack, openPage)
