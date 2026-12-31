package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.delivery.ShipmentReadScreen

data object DeliveryProofPageMeta:NativePageMeta(){
 override val pageId="delivery-proof"
 override val title="ডেলিভারির প্রমাণ"
 override val category="Orders & Logistics"
 override val kind=NativePageKind.CONTENT
 override val endpoint:String?=null
 override val summary="Recorded shipment events and buyer acknowledgment are separate from a signature or private proof photograph."
 override val tabHint="profile"
 override val bullets=emptyList<String>()
 override val related=listOf(NativePageLink("buyer-orders","আমার অর্ডার"))
}
@Composable fun DeliveryProofScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 ShipmentReadScreen("delivery-proof",query,onBack,openPage)
}
