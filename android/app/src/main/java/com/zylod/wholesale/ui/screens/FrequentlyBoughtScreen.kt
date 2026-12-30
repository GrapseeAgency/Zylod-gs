package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pages.NativePageLink

data object FrequentlyBoughtPageMeta:NativePageMeta(){
    override val pageId="frequently-bought"
    override val title="একসঙ্গে কেনাকাটা"
    override val category="Shopping & Products"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Open a real listing and review related products."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("cart","Cart"))
}

@Composable
fun FrequentlyBoughtScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    FrequentlyBoughtTogetherScreen(onBack,openPage,query)
}
