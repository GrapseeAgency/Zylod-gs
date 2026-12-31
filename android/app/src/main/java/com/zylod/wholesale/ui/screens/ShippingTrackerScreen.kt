package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.delivery.ShipmentReadScreen

data object ShippingTrackerPageMeta:NativePageMeta(){
 override val pageId="shipping-tracker"
 override val title="চালান ট্র্যাকিং"
 override val category="Orders & Logistics"
 override val kind=NativePageKind.CONTENT
 override val endpoint:String?=null
 override val summary="Selected shipment tracking and authorized driver position; stale locations are not live."
 override val tabHint="profile"
 override val bullets=emptyList<String>()
 override val related=listOf(NativePageLink("buyer-orders","আমার অর্ডার"))
}
@Composable fun ShippingTrackerScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 ShipmentReadScreen("shipping-tracker",query,onBack,openPage)
}
