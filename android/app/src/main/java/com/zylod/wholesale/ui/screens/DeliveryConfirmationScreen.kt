package com.zylod.wholesale.ui.screens
import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.delivery.ShipmentDecisionScreen
data object DeliveryConfirmationPageMeta:NativePageMeta(){
 override val pageId="delivery-confirmation"
 override val title="পণ্য প্রাপ্তি নিশ্চিতকরণ"
 override val category="Orders & Logistics"
 override val kind=NativePageKind.CONTENT
 override val endpoint:String?=null
 override val summary="Owner-scoped native shipment review and immutable original filing."
}
@Composable fun DeliveryConfirmationScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 ShipmentDecisionScreen("delivery-confirmation",query,onBack,openPage)
}
