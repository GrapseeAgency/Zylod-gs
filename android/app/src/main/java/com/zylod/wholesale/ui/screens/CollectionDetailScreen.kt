package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.wishlist.PrivateCollectionsScreen

data object CollectionDetailPageMeta : NativePageMeta() {
    override val pageId = "collection-detail"
    override val title = "Collection details"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/buyer/collections-register"
    override val summary = "Owner collections and exact reviewed membership changes. New collections start private; no account is shared."
    override val tabHint = ""
    override val bullets = listOf("Use current owner records; read the original after interrupted changes.")
    override val related = listOf(NativePageLink("collections","Collections"), NativePageLink("wishlist","Wishlist"))
}

@Composable fun CollectionDetailScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    PrivateCollectionsScreen("collection-detail",onBack,openPage,query)
}
