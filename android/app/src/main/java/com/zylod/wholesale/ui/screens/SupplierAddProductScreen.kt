package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.seller.ApprovedListingScreen

data object SupplierAddProductPageMeta : NativePageMeta() {
    override val pageId = "supplier-add-product"
    override val title = "পণ্য যোগ করুন"
    override val category = "Seller & Supplier"
    override val kind = NativePageKind.SUPPLIERS
    override val endpoint: String? = null
    override val summary = "অনুমোদিত বিক্রেতার পণ্য তৈরির খসড়া ও মূল জমা।"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = emptyList<com.zylod.wholesale.ui.pages.NativePageLink>()
}

@Composable
fun SupplierAddProductScreen(onBack:(()->Unit)?,openPage:(pageId:String,query:String)->Unit,query:String) =
    ApprovedListingScreen(onBack,openPage,query)
