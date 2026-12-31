package com.zylod.wholesale.ui.screens

import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta

/** Owned by DirectOrderScreen. These navigation labels cannot place an order. */
data object BuyNowPageMeta:NativePageMeta(){
    override val pageId="buy-now"
    override val title="এখনই কিনুন"
    override val category="Shopping & Products"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="একটি পণ্যের অর্ডার নিশ্চিত করুন"
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("orders","আমার অর্ডার"))
}
