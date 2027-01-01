package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.wishlist.PartnerSheetScreen

data object WishlistSharePagePageMeta : NativePageMeta() {
    override val pageId = "wishlist-share-page"
    override val title = "Shared lists"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/buyer/partner-sheets"
    override val summary = "Reviewed, expiring links show only the explicitly selected eligible listing records."
    override val tabHint = ""
    override val bullets = listOf("Private account notes are not shared. No link is issued or message sent by navigation.")
    override val related = listOf(NativePageLink("shared-wishlist","Shared lists"),NativePageLink("wishlist","Wishlist"))
}
@Composable fun WishlistSharePageScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    PartnerSheetScreen("wishlist-share-page",onBack,openPage,query)
}
