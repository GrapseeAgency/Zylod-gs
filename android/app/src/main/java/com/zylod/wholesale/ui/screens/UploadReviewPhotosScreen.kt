package com.zylod.wholesale.ui.screens

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink

data object UploadReviewPhotosPageMeta : NativePageMeta() {
    override val pageId = "upload-review-photos"
    override val title = "পর্যালোচনার ছবি"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null // action requires a confirmed buyer + selected real product
    override val summary = "ক্রেতার নির্বাচিত পণ্যের পর্যালোচনায় ছবি যুক্ত করুন।"
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(
        NativePageLink("write-review", "Write Review"),
    )
}

@Composable fun UploadReviewPhotosScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    com.zylod.wholesale.ui.reviews.WriteReviewScreen("upload-review-photos",onBack,openPage,query)
}
