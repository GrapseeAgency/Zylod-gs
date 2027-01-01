package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.finance.SalesInsightsScreen

data object SellerCustomerInsightsPageMeta : NativePageMeta(){
 override val pageId="seller-customer-insights";override val title="বিক্রয় বিশ্লেষণ";override val category="Seller operations";override val kind=NativePageKind.ORDERS
 override val endpoint:String?=null;override val summary="Verified seller analytics from participating shipment records."
 override val tabHint="";override val bullets=emptyList<String>();override val related=emptyList<NativePageLink>()
}
@Composable fun SellerCustomerInsightsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String)=SalesInsightsScreen(onBack,openPage,query,"customers")
