package com.zylod.wholesale.ui.finance

import androidx.compose.runtime.Composable

@Composable
fun RefundToWalletScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    OwnerEvidenceScreen("refund",onBack,openPage,query)
}
