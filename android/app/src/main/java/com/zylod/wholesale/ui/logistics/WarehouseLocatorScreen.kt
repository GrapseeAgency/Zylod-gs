package com.zylod.wholesale.ui.logistics

import androidx.compose.runtime.Composable

@Composable fun WarehouseLocatorScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) =
    PublicWarehouseScreen(pageId,onBack,openPage,query)
