package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*

data object SizeChartPageMeta : NativePageMeta() {
    override val pageId = "size-chart"
    override val title = "মাপ নির্বাচন"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/products/{id}"
    override val summary = "Select actual size variant from the published product."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("size-guide","Size guide"), NativePageLink("product-detail","Product detail"))
}
@Composable fun SizeChartScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=NativeSizeScreen(true,onBack,openPage,query)
