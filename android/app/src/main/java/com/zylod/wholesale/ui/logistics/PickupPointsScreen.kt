package com.zylod.wholesale.ui.logistics

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.delivery.ShipmentPickupScreen
@Composable fun PickupPointsScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=ShipmentPickupScreen(pageId,query,onBack,openPage)
