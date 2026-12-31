package com.zylod.wholesale.ui.finance

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.wallet.OwnerWalletScreen

@Composable
fun BalanceOverviewScreen(onBack:(()->Unit)?,openPage:(pageId:String,query:String)->Unit,query:String){
    OwnerWalletScreen(onBack,openPage,breakdown=true)
}
