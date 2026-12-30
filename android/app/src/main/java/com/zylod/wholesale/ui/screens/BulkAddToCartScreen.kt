package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pages.NativePageLink

data object BulkAddToCartPageMeta:NativePageMeta(){
    override val pageId="bulk-add-to-cart"
    override val title="একসঙ্গে কার্টে যোগ"
    override val category="Shopping & Products"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Review exact selected listing quantities and cart results."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("cart","Cart"))
}

/** 037-02's native registry entry uses the same real reviewed worksheet;
 * without a supplied listing, no invented bundle or success is displayed. */
@Composable
fun BulkAddToCartScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    FrequentlyBoughtTogetherScreen(onBack,openPage,query)
}
