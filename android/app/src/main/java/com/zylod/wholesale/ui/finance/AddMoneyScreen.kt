package com.zylod.wholesale.ui.finance

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.wallet.FundingReportScreen

@Composable
fun AddMoneyScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    FundingReportScreen(onBack,openPage)
}
