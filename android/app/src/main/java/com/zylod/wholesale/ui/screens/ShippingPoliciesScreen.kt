package com.zylod.wholesale.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.legal.*
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

data object ShippingPoliciesPageMeta:NativePageMeta(){
    override val pageId="shipping-policies"
    override val title="ডেলিভারি নীতিমালা"
    override val category="Orders & Logistics"
    override val kind=NativePageKind.CONTENT
    override val endpoint="api/legal/shipping_policy"
    override val summary="Published delivery policy and its own active FAQs. No implied fee, deadline or insurance terms."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("shipping-calculator","Shipping calculator"),NativePageLink("help-center","Help center"))
}

@Composable fun ShippingPoliciesScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val context=LocalContext.current;val lang=LocalZylodLanguage.current;val bn=lang.code!="en"
    val vm:MarketplacePolicyViewModel=viewModel(key="delivery-policy-084"){MarketplacePolicyViewModel(context.applicationContext,MarketPolicyRoute.SHIPPING)}
    val s by vm.state.collectAsStateWithLifecycle()
    var section by rememberSaveable(query){mutableStateOf("home")}
    var expanded by rememberSaveable(section){mutableStateOf<String?>(null)}
    LaunchedEffect(section){vm.load()}
    BackHandler(section!="home"){section="home"}
    AuthReferenceFrame(zText("ডেলিভারি নীতিমালা","Delivery policy"),if(section!="home")({section="home"})else onBack,
        if(section=="home")zText("সহায়তা","Help")else zText("ফিরে যান","Back"),{if(section=="home")openPage("help-center","")else section="home"}){
        Text(when(section){"detail"->zText("স্থানীয় ডেলিভারি নীতি","Local delivery policy");"faq"->zText("ডেলিভারি নীতির সাধারণ প্রশ্ন","Delivery policy questions");else->zText("ডেলিভারি সংক্রান্ত তথ্য","Delivery information")},style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        if(section!="faq")when(s.docState){
            MarketReadState.LOADING->LinearProgressIndicator(Modifier.fillMaxWidth())
            MarketReadState.ERROR->{AuthReferenceStatus(zText("নীতি লোড করা যায়নি।","Could not load the policy."));AuthReferenceLink(zText("আবার চেষ্টা","Retry"),vm::load)}
            MarketReadState.MISSING->{AuthReferenceStatus(zText("বর্তমানে ডেলিভারি নীতি প্রকাশিত নেই।","No delivery policy is currently published."),false);AuthReferenceLink(zText("আবার যাচাই","Check again"),vm::load)}
            MarketReadState.READY->s.document?.let{doc->
                Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        Text(doc.displayedTitle(bn),fontWeight=FontWeight.Bold);Text(zText("সংস্করণ: ","Version: ")+lang.digits(doc.version.orEmpty()))
                        doc.effectiveDate?.takeIf(String::isNotBlank)?.let{Text(zText("কার্যকর: ","Effective: ")+lang.digits(dhakaPolicyDate(it,false,bn)))}
                        doc.updatedAt?.takeIf(String::isNotBlank)?.let{Text(zText("হালনাগাদ: ","Updated: ")+lang.digits(dhakaPolicyDate(it,true,bn)))}
                        if(bn&&!doc.bengaliAvailable())Text("বাংলা সংস্করণ প্রকাশিত নেই। মূল ইংরেজি দেখানো হচ্ছে।")else if(!bn&&(doc.titleEn.isNullOrBlank()||doc.contentEn.isNullOrBlank()))Text("No English edition is published. Showing the Bengali original.")
                        if(section=="detail"){HorizontalDivider();Text(doc.displayedContent(bn),Modifier.testTag("delivery-policy-body"))}
                    }
                }
            }
        }
        if(section=="home"){
            PolicyChoice(zText("ডেলিভারি সময়","Delivery timing"),zText("স্থানীয় ডেলিভারির প্রকাশিত নিয়ম দেখুন","Read the published delivery rules"),"delivery-policy-detail"){section="detail"}
            PolicyChoice(zText("খরচ","Cost"),zText("চালানের ভাড়া যাচাই করুন","Check a shipment quote"),"delivery-policy-quote"){openPage("shipping-calculator","")}
            PolicyChoice(zText("পণ্য গ্রহণ","Receiving goods"),zText("নিজের অর্ডার থেকে চালান বাছুন","Choose the shipment from your orders"),"delivery-policy-order"){openPage("buyer-orders","")}
            PolicyChoice(zText("ডেলিভারি নীতির সাধারণ প্রশ্ন","Delivery policy questions"),zText("শুধু এই নীতির প্রকাশিত উত্তর","Published answers for this policy"),"delivery-policy-faq"){section="faq"}
        }
        if(section=="detail"){
            Text(zText("কোনো নির্দিষ্ট চালানের ভাড়া বা সময় এই পাতায় হিসাব করা হয় না।","This page does not calculate a shipment-specific charge or date."))
            AuthReferenceLink(zText("শিপিং খরচ যাচাই","Check shipping costs"),{openPage("shipping-calculator","")})
        }
        if(section=="faq")when(s.faqState){
            MarketReadState.LOADING->LinearProgressIndicator(Modifier.fillMaxWidth())
            MarketReadState.ERROR->{AuthReferenceStatus(zText("সাধারণ প্রশ্ন লোড করা যায়নি।","Could not load the published questions."));AuthReferenceLink(zText("আবার চেষ্টা","Retry"),vm::load)}
            else->{if(s.faqs.isEmpty())Text(zText("এই নীতির জন্য কোনো প্রশ্ন প্রকাশিত নেই।","No questions are published for this policy."));s.faqs.forEach{faq->key(faq.id){
                PolicyChoice(faq.question(bn),if(expanded==faq.id)zText("উত্তর বন্ধ করুন","Hide answer")else zText("উত্তর দেখুন","Read answer"),"delivery-faq-"+faq.id){expanded=if(expanded==faq.id)null else faq.id}
                if(expanded==faq.id){if(bn&&!faq.hasBengali())Text("প্রকাশিত ইংরেজি উত্তর।")else if(!bn&&!faq.hasEnglish())Text("Published Bengali answer.");Text(faq.answer(bn),Modifier.testTag("delivery-faq-answer"))}
            }}}
        }
    }
}

@Composable private fun PolicyChoice(label:String,desc:String,tag:String,go:()->Unit){
 Surface(onClick=go,shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag)){
  Column(Modifier.padding(horizontal=12.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(3.dp)){Text(label,fontWeight=FontWeight.Bold);Text(desc,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)}
 }
}
