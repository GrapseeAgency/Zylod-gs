package com.zylod.wholesale.ui.screens
import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.catalog.CatalogBrowseScreen
import com.zylod.wholesale.ui.pages.*
data object ProductListPageMeta : NativePageMeta() {
    override val pageId = "product-list"
    override val title = "Product List"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = "api/products?limit=20&page=1"
    override val summary="Native validated, paginated catalog with exact wholesale purchasing terms."
    override val tabHint="home"
    override val bullets=listOf("Grid and list share one exact filtered catalog.")
    override val related=listOf(NativePageLink("category-browser","Categories"))
}

@Composable fun ProductListScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    CatalogBrowseScreen(categoryRequired=false,routeQuery=query,onBack=onBack,openPage=openPage)
}
