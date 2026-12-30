package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.legal.MarketPolicyRoute
import com.zylod.wholesale.ui.legal.MarketplacePolicyScreen
import com.zylod.wholesale.ui.pages.*

data object CookiePreferencesPageMeta : NativePageMeta() {
    override val pageId = "cookie-preferences"
    override val title = "কুকি ও সংরক্ষণের পছন্দ"
    override val category = "Legal & Policies"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/legal/cookie_policy"
    override val summary = "Current published policy and applicable FAQs; no invented legal terms."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("help-center","Help center"))
}
@Composable fun CookiePreferencesScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) =
    MarketplacePolicyScreen(MarketPolicyRoute.COOKIE_PREFERENCES,onBack,openPage)
