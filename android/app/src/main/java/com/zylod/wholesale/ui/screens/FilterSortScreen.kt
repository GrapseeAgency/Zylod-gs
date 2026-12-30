package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.catalog.CatalogBrowseScreen
import com.zylod.wholesale.ui.catalog.parseCatalogQuery
import com.zylod.wholesale.ui.pages.*
data object FilterSortPageMeta : NativePageMeta() {
    override val pageId = "filter-sort"
    override val title = "Filter Sort"
    override val category = "Zylod Marketplace"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary="Apply one validated filter draft to its originating catalog."
    override val tabHint="home"
    override val bullets=listOf("Cancel or Back leaves the originating catalog unchanged.")
    override val related=listOf(NativePageLink("product-list","All products"))
}
@Composable fun FilterSortScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val q=parseCatalogQuery(query,false)
    CatalogBrowseScreen(categoryRequired=q.category!=null||q.categoryId!=null,routeQuery=query,onBack=onBack,openPage=openPage,enterFilters=true)
}
