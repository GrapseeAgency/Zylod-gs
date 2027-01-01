package com.zylod.wholesale.ui.finance
import androidx.compose.runtime.Composable

@Composable fun SellerFinanceScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    SellerEvidenceScreen(false,onBack,openPage,query)
}
