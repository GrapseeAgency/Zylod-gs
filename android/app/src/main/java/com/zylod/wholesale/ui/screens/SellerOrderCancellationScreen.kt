package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.seller.SellerShipmentScreen

data object SellerOrderCancellationPageMeta : NativePageMeta(){
 override val pageId="seller-order-cancellation";override val title="বিক্রেতা বাতিল পর্যালোচনা";override val category="Seller operations";override val kind=NativePageKind.ORDERS
 override val endpoint:String?=null;override val summary="Participating seller shipment and original picking record."
 override val tabHint="";override val bullets=emptyList<String>();override val related=emptyList<NativePageLink>()
}
@Composable fun SellerOrderCancellationScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=SellerShipmentScreen(onBack,openPage,query,"cancel")
