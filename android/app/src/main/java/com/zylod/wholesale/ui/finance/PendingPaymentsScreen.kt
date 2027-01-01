package com.zylod.wholesale.ui.finance

import androidx.compose.runtime.Composable

@Composable
fun PendingPaymentsScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    OwnerEvidenceScreen("pending",onBack,openPage,query)
}
