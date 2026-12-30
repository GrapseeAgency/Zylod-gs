package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.auth.ContactVerificationScreen
import com.zylod.wholesale.ui.auth.VerificationChannel
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object PhoneVerificationPageMeta : NativePageMeta() {
    override val pageId = "phone-verification"
    override val title = "Phone Verification"
    override val category = "Account & Profile"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Confirm the current account's phone contact."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("help-center", "Help Center"),
        NativePageLink("otp-verification", "Otp Verification"),
    )
}


/** Dedicated native owner; query arguments never carry the contact to verify. */
@Suppress("UNUSED_PARAMETER")
@Composable
fun PhoneVerificationScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) = ContactVerificationScreen(VerificationChannel.PHONE, onBack, openPage)
