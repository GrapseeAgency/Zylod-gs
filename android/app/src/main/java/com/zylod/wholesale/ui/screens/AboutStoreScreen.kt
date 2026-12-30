package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.pages.*

data object AboutStorePageMeta : NativePageMeta() {
    override val pageId = "about-store"
    override val title = "সরবরাহকারীর তথ্য"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/suppliers/{id}"
    override val summary = "Exact public supplier profile and store link; no invented verification."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("supplier-products","Supplier products"),NativePageLink("seller-storefront","Store"))
}
@Composable fun AboutStoreScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val id=RouteQueryHelper.queryParam(query,"supplierId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
    PublicSupplierCatalog(true,id,onBack,openPage)
}
