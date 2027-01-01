package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.seller.ShipmentDeskScreen

data object SellerBulkOrderInquiryPageMeta : NativePageMeta(){
 override val pageId="seller-bulk-order-inquiry";override val title="বাল্ক অর্ডার চাহিদা";override val category="Seller operations";override val kind=NativePageKind.ORDERS
 override val endpoint:String?=null;override val summary="Participating seller shipment and original picking record."
 override val tabHint="";override val bullets=emptyList<String>();override val related=emptyList<NativePageLink>()
}
@Composable fun SellerBulkOrderInquiryScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=ShipmentDeskScreen(onBack,openPage,query,"requests")
