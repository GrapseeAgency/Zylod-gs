package com.zylod.wholesale.ui.screens
import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.account.TaxInformationScreen
data object TaxComplianceGuidePageMeta : NativePageMeta(){
 override val pageId="tax-compliance-guide";override val title="Tax document review";override val category="Settings & App";override val kind=NativePageKind.CONTENT;override val endpoint:String?=null;override val summary="Read the signed-in business's actual TIN certificate review metadata. No statutory rate, issuer verification or private file download is implied.";override val tabHint="profile";override val bullets=emptyList<String>();override val related=listOf(NativePageLink("tax-information","Tax register"),NativePageLink("submit-ticket","Ask for help"))
}
@Composable fun TaxComplianceGuideScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){TaxInformationScreen(onBack,openPage,"docs")}
