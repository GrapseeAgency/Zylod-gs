package com.zylod.wholesale.ui.finance

import androidx.compose.runtime.Composable

@Composable fun CreditScoreScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    CreditAvailabilityScreen(true,pageId,onBack,openPage,query)
}
