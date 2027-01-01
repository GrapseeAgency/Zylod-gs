package com.zylod.wholesale.ui.finance

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.wallet.ReviewedWithdrawalScreen

/** Both registry aliases open the same owner-bound reviewed workflow. */
@Composable
fun WithdrawScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    ReviewedWithdrawalScreen(onBack,openPage)
}
