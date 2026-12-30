package com.zylod.wholesale.ui.returns

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.address.AddressEditorScreen

/** Native versioned address filing and account-scoped book; the legacy unscoped cache is not read. */
@Composable fun AddressBookScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    AddressEditorScreen(pageId,onBack,openPage,query)
}
