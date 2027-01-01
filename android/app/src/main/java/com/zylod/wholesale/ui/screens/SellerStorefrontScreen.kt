package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.seller.PublicStoreScreen

data object SellerStorefrontPageMeta:NativePageMeta(){
 override val pageId="seller-storefront"
 override val title="Public wholesale storefront"
 override val category="Supplier"
 override val kind=NativePageKind.SUPPLIERS
 override val endpoint="api/supplier/storefront"
 override val summary="Exact public storefront and its published catalog."
 override val tabHint=""
 override val bullets=listOf("A missing store is never replaced by the signed-in seller.")
 override val related=listOf(NativePageLink("supplier-products","Supplier catalog"))
}
@Composable fun SellerStorefrontScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){PublicStoreScreen("seller-storefront",onBack,openPage,query)}
