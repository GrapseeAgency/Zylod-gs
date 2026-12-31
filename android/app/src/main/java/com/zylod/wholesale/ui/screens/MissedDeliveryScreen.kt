package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.delivery.ShipmentReadScreen

data object MissedDeliveryPageMeta:NativePageMeta(){
 override val pageId="missed-delivery"
 override val title="মিস হওয়া ডেলিভারি"
 override val category="Orders & Logistics"
 override val kind=NativePageKind.CONTENT
 override val endpoint:String?=null
 override val summary="A route or untimed status is not evidence of an attempted delivery; an order-wide request is not a confirmed shipment slot."
 override val tabHint="profile"
 override val bullets=emptyList<String>()
 override val related=listOf(NativePageLink("buyer-orders","আমার অর্ডার"))
}
@Composable fun MissedDeliveryScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 ShipmentReadScreen("missed-delivery",query,onBack,openPage)
}
