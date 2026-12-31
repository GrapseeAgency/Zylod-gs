package com.zylod.wholesale.ui.wallet

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.wallet.OwnerWalletScreen

@Composable
fun WalletScreen(onBack:(()->Unit)?,openPage:(pageId:String,query:String)->Unit,query:String){
    OwnerWalletScreen(onBack,openPage,breakdown=false)
}
