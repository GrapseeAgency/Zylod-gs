package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

data object AccountSuspendedPageMeta:NativePageMeta(){
    override val pageId="account-suspended"
    override val title="অ্যাকাউন্ট স্থগিত"
    override val category="Account & Profile"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Only verified sign-in rejection can establish an account suspension."
    override val tabHint=""
    override val bullets=listOf("No review or appeal timeline is asserted without an actual support record.")
    override val related=listOf(NativePageLink("help-center","সহায়তা কেন্দ্র"))
}
@Composable
fun AccountSuspendedScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    com.zylod.wholesale.ui.auth.AccountSuspendedScreen("","","","",onSignOut=onBack?:{openPage("login","")},onSupport={openPage("help-center","")})
}
