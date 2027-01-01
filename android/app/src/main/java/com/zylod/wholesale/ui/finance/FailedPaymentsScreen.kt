package com.zylod.wholesale.ui.finance

import androidx.compose.runtime.Composable

@Composable
fun FailedPaymentsScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    OwnerEvidenceScreen("failed",onBack,openPage,query)
}
