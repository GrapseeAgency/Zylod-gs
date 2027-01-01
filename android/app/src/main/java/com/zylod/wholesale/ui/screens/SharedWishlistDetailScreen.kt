package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.wishlist.PartnerSheetScreen

data object SharedWishlistDetailPageMeta : NativePageMeta() {
    override val pageId = "shared-wishlist-detail"
    override val title = "Shared lists"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/partner-sheets/read"
    override val summary = "Reviewed, expiring links show only the explicitly selected eligible listing records."
    override val tabHint = ""
    override val bullets = listOf("Private account notes are not shared. No link is issued or message sent by navigation.")
    override val related = listOf(NativePageLink("shared-wishlist","Shared lists"),NativePageLink("wishlist","Wishlist"))
}
@Composable fun SharedWishlistDetailScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    PartnerSheetScreen("shared-wishlist-detail",onBack,openPage,query)
}
