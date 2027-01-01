package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.seller.SellerEvidenceScreen

data object SupplierVerificationStatusPageMeta : NativePageMeta() {
 override val pageId="supplier-verification-status"
 override val title="Seller verification"
 override val category="Seller tools"
 override val kind=NativePageKind.CONTENT
 override val endpoint="api/supplier/verification-register"
 override val summary="Private marketplace evidence belongs to the current supplier profile only."
 override val tabHint=""
 override val bullets=listOf("Marketplace review is separate from the issuing authority, bank or supplier identity.")
 override val related=listOf(NativePageLink("seller-verification","Marketplace verification"))
}
@Composable fun SupplierVerificationStatusScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 SellerEvidenceScreen("supplier-verification-status",onBack,openPage,query)
}
