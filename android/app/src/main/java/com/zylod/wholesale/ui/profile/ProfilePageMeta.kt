package com.zylod.wholesale.ui.profile

import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Registry metadata only; ProfileScreen reads the latest session owner's profile. */
data object ProfilePageMeta : NativePageMeta() {
    override val pageId = "profile"
    override val title = "Profile"
    override val category = "Account & Profile"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Native role-scoped account profile, verified contacts, business details and account settings."
    override val tabHint = "profile"
    override val bullets = listOf("Read the current authenticated profile; do not fill missing names from cached identity.")
    override val related = listOf(
        NativePageLink("my-profile", "My profile"),
        NativePageLink("edit-profile", "Personal details"),
        NativePageLink("account-settings", "Account settings"),
    )
}
