package com.zylod.wholesale.ui.screens
import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.delivery.ShipmentReadScreen
data object RescheduleDeliveryPageMeta:NativePageMeta(){
 override val pageId="reschedule-delivery";override val title="ডেলিভারির সময় পরিবর্তন";override val category="Orders & Logistics";override val kind=NativePageKind.CONTENT
 override val endpoint:String?=null;override val summary="Selected assigned-driver offers, versioned booking and historical receipts."
 override val tabHint="profile";override val bullets=emptyList<String>();override val related=listOf(NativePageLink("missed-delivery","ডেলিভারি চেষ্টা"))
}
@Composable fun RescheduleDeliveryScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){ShipmentReadScreen("reschedule-delivery",query,onBack,openPage)}
