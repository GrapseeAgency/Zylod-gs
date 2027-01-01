package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.seller.ReviewedListingEditScreen

data object EditProductPageMeta : NativePageMeta() {
    override val pageId = "edit-product"
    override val title = "পণ্য সম্পাদনা"
    override val category = "Seller & Supplier"
    override val kind = NativePageKind.SUPPLIERS
    override val endpoint: String? = null
    override val summary = "অনুমোদিত বিক্রেতার নির্দিষ্ট পণ্যের সংশোধন ও মূল জমা।"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = emptyList<com.zylod.wholesale.ui.pages.NativePageLink>()
}

@Composable
fun EditProductScreen(onBack:(()->Unit)?,openPage:(pageId:String,query:String)->Unit,query:String) =
    ReviewedListingEditScreen(onBack,openPage,query)
