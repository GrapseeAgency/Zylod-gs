package com.zylod.wholesale.ui.screens
import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.finance.SellerReportScreen
import com.zylod.wholesale.ui.pages.*

data object RevenueReportsPageMeta : NativePageMeta(){
    override val pageId="revenue-reports"
    override val title="আয়ের রিপোর্ট"
    override val category="সরবরাহকারীর হিসাব"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?="api/finance/earnings"
    override val summary="নির্বাচিত সময়ের প্রকৃত নথিভুক্ত হিসাব।"
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("seller-payouts","বিক্রেতার পেআউট"))
}
@Composable fun RevenueReportsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    SellerReportScreen(onBack,openPage,query)
}
