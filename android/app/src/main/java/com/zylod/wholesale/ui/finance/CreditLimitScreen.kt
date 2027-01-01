package com.zylod.wholesale.ui.finance

import androidx.compose.runtime.Composable

@Composable fun CreditLimitScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    CreditAvailabilityScreen(false,pageId,onBack,openPage,query)
}
