package com.zylod.wholesale.ui.home
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.ui.theme.LocalZylodLanguage

@OptIn(ExperimentalMaterial3Api::class,ExperimentalComposeUiApi::class)
@Composable internal fun HomeBannerDestination(title:String,plan:HomeBannerPlan,onDismiss:()->Unit,onOpen:()->Unit){
    val t=LocalZylodLanguage.current::choose
    ModalBottomSheet(onDismissRequest=onDismiss,modifier=Modifier.semantics { testTagsAsResourceId=true }){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(t("ব্যানারের গন্তব্য","Banner destination"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text(title,style=MaterialTheme.typography.titleMedium)
            Text(when(plan.subject){
                BannerSubject.Product->t("নির্বাচিত পণ্যের বর্তমান পাইকারি শর্ত দেখুন।","View this product’s current wholesale terms.")
                BannerSubject.Category->t("নির্দিষ্ট বিভাগের বর্তমান পণ্য দেখুন।","Browse the products in this department.")
                BannerSubject.Directory->t("প্রকাশিত ক্যাটাগরির তালিকা দেখুন।","Open the published category directory.")
                BannerSubject.Offers->t("প্রকাশিত অফারের বর্তমান অবস্থা দেখুন।","Check the current status of published offers.")
                BannerSubject.PausedOffers->t("এই অফার কর্মসূচি এখন বন্ধ। পরিবর্তে সাধারণ পণ্য দেখতে পারেন।","The offer program is paused. You can browse the regular catalog instead.")
                BannerSubject.Catalog->t("প্রকাশিত পাইকারি পণ্যের তালিকা দেখুন।","Open the published wholesale catalog.")
                BannerSubject.Discovery->t("এই ব্যানারের প্রকাশিত সংগ্রহ দেখুন।","Open the published collection for this banner.")
            })
            Button(onClick=onOpen,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("home-banner-continue")){
                Text(if(plan.subject==BannerSubject.PausedOffers)t("সাধারণ পণ্য দেখুন","Browse regular products") else t("গন্তব্য খুলুন","Open destination"))
            }
            TextButton(onClick=onDismiss,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t("ফিরে যান","Back"))}
        }
    }
}
