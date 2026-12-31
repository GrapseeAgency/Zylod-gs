package com.zylod.wholesale.ui.screens
import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.delivery.*
data object CustomsClearancePageMeta:NativePageMeta(){
 override val pageId="customs-clearance";override val title="কাস্টমসের অবস্থা";override val category="Orders & Logistics";override val kind=NativePageKind.CONTENT
 override val endpoint:String?=null
 override val summary="Shipment-identifiable order context with an explicit gate for unavailable external evidence."
 override val tabHint="";override val bullets=emptyList<String>();override val related=listOf(NativePageLink("shipping-tracker","Shipment records"))
}
@Composable fun CustomsClearanceScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=CrossBorderScreen(BorderPage.CUSTOMS,query,onBack,openPage)
