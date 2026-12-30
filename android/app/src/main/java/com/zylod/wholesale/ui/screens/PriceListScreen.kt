package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.catalog.CatalogBrowseScreen
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.pages.*

data object PriceListPageMeta : NativePageMeta() {
    override val pageId = "price-list"
    override val title = "ক্যাটালগের মূল্য তালিকা"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint = "api/products"
    override val summary = "Catalog purchase terms; exact product opens current server tier pricing."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("bulk-pricing","Bulk pricing"),NativePageLink("wholesale-catalog","Wholesale catalog"))
}
@Composable fun PriceListScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val id=RouteQueryHelper.queryParam(query,"productId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
    if(id.isNotBlank())BulkPricingScreen(onBack,openPage,query)
    else CatalogBrowseScreen(false,query,onBack,{page,q->openPage(if(page=="product-detail")"bulk-pricing"else page,q)})
}
