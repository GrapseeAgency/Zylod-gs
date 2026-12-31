package com.zylod.wholesale.ui.screens
import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.delivery.ShipmentDecisionScreen
data object OrderFeedbackPageMeta:NativePageMeta(){
 override val pageId="order-feedback"
 override val title="অর্ডারের মতামত"
 override val category="Orders & Logistics"
 override val kind=NativePageKind.CONTENT
 override val endpoint:String?=null
 override val summary="Owner-scoped native shipment review and immutable original filing."
}
@Composable fun OrderFeedbackScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 ShipmentDecisionScreen("order-feedback",query,onBack,openPage)
}
