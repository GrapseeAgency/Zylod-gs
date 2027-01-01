package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.seller.SellerApplicationScreen

data object VendorRegistrationPageMeta : NativePageMeta(){
 override val pageId="vendor-registration"
 override val title="Apply to become a supplier"
 override val category="Seller tools"
 override val kind=NativePageKind.CONTENT
 override val endpoint="api/buyer/seller-application"
 override val summary="File private evidence and published policy consent before marketplace staff review."
 override val tabHint=""
 override val bullets=listOf("Filing a buyer application never grants a supplier role or publishes a company.")
 override val related=listOf(NativePageLink("seller-verification","Seller verification"))
}
@Composable fun VendorRegistrationScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){SellerApplicationScreen(onBack,openPage,query)}
