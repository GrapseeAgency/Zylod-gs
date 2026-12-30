package com.zylod.wholesale.ui.legal

import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.serialization.Serializable
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.GET

internal enum class MarketPolicyRoute(val type:String,val bn:String,val en:String,val faqOnly:Boolean=false){
    RETURN("return_policy","রিটার্ন নীতি","Return policy"),
    RETURN_PROCESS("return_policy","রিটার্নের ধাপ","Return process"),
    NON_RETURNABLE("return_policy","ফেরত অযোগ্য পণ্য","Non-returnable items"),
    RETURN_FAQ("return_policy","রিটার্নের প্রশ্ন","Return FAQ",true),
    SHIPPING("shipping_policy","শিপিং নীতি","Shipping policy"),
    INTERNATIONAL("shipping_policy","আন্তর্জাতিক শিপিং","International shipping"),
    SHIPPING_DETAIL("shipping_policy","শিপিং শর্ত বিস্তারিত","Shipping policy details"),
    PAYMENT("payment_terms","পেমেন্টের শর্ত","Payment terms"),
    PAYMENT_DETAIL("payment_terms","পেমেন্ট মাধ্যমের বিবরণ","Payment methods guide"),
    PAYMENT_FAQ("payment_terms","পেমেন্টের সাধারণ প্রশ্ন","Payment FAQ",true),
    WHOLESALE("wholesale_terms","পাইকারি শর্ত","Wholesale terms"),
    AGREEMENT("wholesale_terms","পাইকারি চুক্তি","Wholesale agreement"),
    WHOLESALE_FAQ("wholesale_terms","পাইকারি কেনার সাধারণ প্রশ্ন","Wholesale FAQ",true),
    COOKIE("cookie_policy","কুকি নীতি","Cookie policy"),
    COOKIE_PREFERENCES("cookie_policy","কুকি ও সংরক্ষণের পছন্দ","Cookie and storage preferences"),
    COOKIE_FAQ("cookie_policy","কুকি সাধারণ প্রশ্ন","Cookie FAQ",true),
    DMCA("dmca_policy","কপিরাইট নীতি","Copyright policy"),
    DMCA_SUBMIT("dmca_policy","স্বত্ব অভিযোগ জমা","Copyright report"),
    DMCA_FAQ("dmca_policy","স্বত্ব অভিযোগের প্রশ্ন","Copyright FAQ",true),
}
internal enum class MarketReadState { LOADING,READY,MISSING,ERROR }
@Serializable internal data class CookiePreferenceRecord(val id:String,val consentType:String,val analyticsAllowed:Boolean,val marketingAllowed:Boolean,val consentedAt:String)
@Serializable internal data class CookiePreferenceEnvelope(val success:Boolean,val data:CookiePreferenceRecord?=null)
internal interface CookiePreferenceReadApi { @GET("api/legal/cookie-consent") suspend fun read():Response<CookiePreferenceEnvelope> }
internal fun exactMarketDocument(type:String,doc:RegistrationPolicyDocument?):RegistrationPolicyDocument?=doc?.takeIf{it.usable(type)}
internal fun exactCookieRecord(record:CookiePreferenceRecord?):CookiePreferenceRecord?=record?.takeIf{
    it.id.isNotBlank()&&it.consentedAt.isNotBlank()&&it.consentType==when{it.analyticsAllowed&&it.marketingAllowed->"all";it.analyticsAllowed->"analytics";it.marketingAllowed->"marketing";else->"necessary"}
}
internal data class MarketPolicyState(val document:RegistrationPolicyDocument?=null,val docState:MarketReadState=MarketReadState.LOADING,
    val faqs:List<PublishedPolicyFaq> = emptyList(),val faqState:MarketReadState=MarketReadState.LOADING,
    val cookie:CookiePreferenceRecord?=null,val cookieState:MarketReadState=MarketReadState.MISSING,val cookieSignIn:Boolean=false)
internal class MarketplacePolicyViewModel(private val context:Context,private val route:MarketPolicyRoute):ViewModel(){
    private val _state=MutableStateFlow(MarketPolicyState());val state=_state.asStateFlow()
    private var job:Job?=null;private var cookieJob:Job?=null;private var generation=0
    private var origin:String?=null;private var owner:String?=null
    private fun retrofit(base:String,token:String?=null):Retrofit{
        val builder=OkHttpClient.Builder()
        if(token!=null)builder.addInterceptor{chain->chain.proceed(chain.request().newBuilder().header("Authorization","Bearer "+token).build())}
        return Retrofit.Builder().baseUrl(base.trimEnd('/')+"/").client(builder.build()).addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
    }
    fun load(){
        job?.cancel();val attempt=++generation
        cookieJob?.cancel();owner=null;origin=null
        _state.value=MarketPolicyState()
        job=viewModelScope.launch{
            try{
                val base=ServerConfig.resolve(context).trimEnd('/')
                origin=base;val client=retrofit(base)
                launch{
                    try{
                        val response=client.create(RegistrationPoliciesApi::class.java).get(route.type)
                        val doc=exactMarketDocument(route.type,response.body()?.takeIf{response.isSuccessful&&it.success}?.data?.document)
                        if(attempt==generation)_state.update{it.copy(document=doc,docState=when{response.code()==404->MarketReadState.MISSING;doc!=null->MarketReadState.READY;else->MarketReadState.ERROR})}
                    }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==generation)_state.update{it.copy(docState=MarketReadState.ERROR)}}
                }
                launch{
                    try{
                        val response=client.create(PublishedPolicyApi::class.java).faqs(route.type)
                        val rows=response.body()?.takeIf{response.isSuccessful&&it.success}?.data
                        if(attempt==generation)_state.update{it.copy(faqs=rows.orEmpty().filter{faq->faq.valid(route.type)}.distinctBy{faq->faq.id},faqState=if(rows==null)MarketReadState.ERROR else MarketReadState.READY)}
                    }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==generation)_state.update{it.copy(faqState=MarketReadState.ERROR)}}
                }
                if(route==MarketPolicyRoute.COOKIE_PREFERENCES)loadCookie()
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==generation)_state.update{it.copy(docState=MarketReadState.ERROR,faqState=MarketReadState.ERROR)}}
        }
    }
    fun clearOwner(){owner=null;cookieJob?.cancel();_state.update{it.copy(cookie=null,cookieState=MarketReadState.MISSING,cookieSignIn=SessionManager.token()==null)}}
    fun checkOwner(){if(owner!=null&&owner!=SessionManager.token())clearOwner()}
    fun loadCookie(){
        val token=SessionManager.token();val base=origin
        cookieJob?.cancel()
        if(token==null){clearOwner();return}
        if(base==null){_state.update{it.copy(cookie=null,cookieState=MarketReadState.ERROR)};return}
        owner=token;_state.update{it.copy(cookie=null,cookieState=MarketReadState.LOADING,cookieSignIn=false)}
        cookieJob=viewModelScope.launch{
            try{
                val response=retrofit(base,token).create(CookiePreferenceReadApi::class.java).read()
                if(owner!=token||SessionManager.token()!=token||origin!=base)return@launch
                val envelope=response.body()?.takeIf{response.isSuccessful&&it.success}
                val record=exactCookieRecord(envelope?.data)
                _state.update{it.copy(cookie=record,cookieSignIn=response.code()==401,cookieState=when{response.code()==401->MarketReadState.MISSING;envelope==null->MarketReadState.ERROR;envelope.data==null->MarketReadState.MISSING;record!=null->MarketReadState.READY;else->MarketReadState.ERROR})}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(owner==token&&SessionManager.token()==token)_state.update{it.copy(cookieState=MarketReadState.ERROR)}}
        }
    }
}

@Composable internal fun MarketplacePolicyScreen(route:MarketPolicyRoute,onBack:(()->Unit)?,openPage:(String,String)->Unit){
    val context=LocalContext.current
    val vm:MarketplacePolicyViewModel=viewModel(key="market-policy-"+route.name){MarketplacePolicyViewModel(context.applicationContext,route)}
    val s by vm.state.collectAsStateWithLifecycle()
    val lang=LocalZylodLanguage.current
    val prefer=lang.code!="en"
    LaunchedEffect(route){vm.load();if(route==MarketPolicyRoute.COOKIE_PREFERENCES)while(true){vm.checkOwner();delay(500)}}
    DisposableEffect(route){onDispose{vm.clearOwner()}}
    AuthReferenceFrame(title=lang.choose(route.bn,route.en),onBack=onBack,onMore={openPage("help-center","")},
        action=zText("সহায়তা","Help"), onAction={openPage("help-center","")}){
        when(route){
            MarketPolicyRoute.RETURN_PROCESS,MarketPolicyRoute.NON_RETURNABLE->AuthReferenceStatus(zText("প্রকাশিত নীতিতে বিবরণ দেখুন। আপনার নির্দিষ্ট অর্ডারের রিটার্ন যোগ্যতা আলাদাভাবে যাচাই করতে হবে।","Read the published policy. Eligibility for your particular order must be checked separately."),isError=false)
            MarketPolicyRoute.INTERNATIONAL,MarketPolicyRoute.SHIPPING_DETAIL->AuthReferenceStatus(zText("প্রকাশিত নীতি ও আপনার নির্দিষ্ট শিপমেন্টের খরচ/সময় আলাদা। নিশ্চিত কোট ছাড়া শুল্ক, পরিবহন বা সময় ধরা হয় না।","Published policy and a particular shipment quote are separate. Freight, customs and timing are not assumed without an actual quote."),isError=false)
            MarketPolicyRoute.PAYMENT_DETAIL->AuthReferenceStatus(zText("বর্তমান অর্ডারে দেখানো অনুমোদিত মাধ্যম ব্যবহার করুন। পেমেন্টের প্রমাণ জমা আর পেমেন্ট নিশ্চিত হওয়া এক নয়।","Use the eligible method shown for the current order. Submitting payment evidence is not confirmation of payment."),isError=false)
            MarketPolicyRoute.AGREEMENT->AuthReferenceStatus(zText("এটি বর্তমান প্রকাশিত পাইকারি নথি; কোনো নির্দিষ্ট অর্ডারে সম্মতির রেকর্ড বা চূড়ান্ত মূল্য নয়।","This is the currently published wholesale document, not acceptance or final pricing for a particular order."),isError=false)
            MarketPolicyRoute.COOKIE,MarketPolicyRoute.COOKIE_PREFERENCES->AuthReferenceStatus(zText("ওয়েবের কুকি ও নেটিভ অ্যাপের স্থানীয় স্টোরেজ আলাদা। অপরিহার্য সেশন স্টোরেজকে ঐচ্ছিক বিজ্ঞাপন সম্মতি হিসেবে দেখানো হয় না।","Web cookies and native app storage are separate. Essential session storage is not optional marketing consent."),isError=false)
            MarketPolicyRoute.DMCA_SUBMIT->AuthReferenceStatus(zText("স্বত্ব অভিযোগের প্রকাশিত নীতি দেখুন। সংস্করণ-নির্ভর ঘোষণার সঙ্গে নিরাপদ জমা নিশ্চিত না হওয়া পর্যন্ত এই পৃষ্ঠা থেকে অভিযোগ পাঠানো যাবে না। সহায়তা টিকিট মূল অভিযোগের রসিদ নয়।","Read the published copyright policy. Filing is unavailable here until a version-bound declaration and reliable receipt are supported. A support ticket is not a copyright filing receipt."),isError=false)
            else->Unit
        }
        if(!route.faqOnly){
            Text(zText("বর্তমান প্রকাশিত নথি","Current published document"),fontSize=16.sp,fontWeight=FontWeight.Bold)
            when(s.docState){
                MarketReadState.LOADING->LinearProgressIndicator(Modifier.fillMaxWidth())
                MarketReadState.MISSING->{AuthReferenceStatus(zText("বর্তমানে এই নথি প্রকাশিত নেই।","This document is not currently published."));AuthReferenceLink(zText("আবার চেষ্টা","Retry"),vm::load)}
                MarketReadState.ERROR->{AuthReferenceStatus(zText("নথি লোড করা যায়নি।","The document could not be loaded."));AuthReferenceLink(zText("আবার চেষ্টা","Retry"),vm::load)}
                MarketReadState.READY->s.document?.let{doc->
                    Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth()){
                        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                            Text(doc.displayedTitle(prefer),fontSize=18.sp,fontWeight=FontWeight.Bold)
                            Text(zText("সংস্করণ: ","Version: ")+lang.digits(doc.version.orEmpty()))
                            doc.effectiveDate?.takeIf(String::isNotBlank)?.let{Text(zText("কার্যকর তারিখ: ","Effective date: ")+lang.digits(dhakaPolicyDate(it,false,prefer)))}
                            if(prefer&&!doc.bengaliAvailable())AuthReferenceStatus("প্রকাশিত বাংলা সংস্করণ নেই। মূল ইংরেজি নথি দেখানো হচ্ছে।",isError=false)
                            if(!prefer&&(doc.titleEn.isNullOrBlank()||doc.contentEn.isNullOrBlank()))AuthReferenceStatus("Published English edition unavailable; displaying Bengali original.",isError=false)
                            HorizontalDivider()
                            Text(doc.displayedContent(prefer),lineHeight=22.sp,modifier=Modifier.testTag("market-policy-body"))
                        }
                    }
                }
            }
        }
        if(route==MarketPolicyRoute.COOKIE_PREFERENCES){
            Text(zText("নথিভুক্ত ওয়েব কুকি পছন্দ","Recorded web cookie preferences"),fontWeight=FontWeight.Bold)
            if(s.cookieSignIn)AuthReferenceLink(zText("রেকর্ড দেখতে লগইন করুন","Sign in to view record"),{openPage("login","")})
            else when(s.cookieState){
                MarketReadState.LOADING->LinearProgressIndicator(Modifier.fillMaxWidth())
                MarketReadState.MISSING->Text(zText("নথিভুক্ত পছন্দ পাওয়া যায়নি।","No recorded preference found."))
                MarketReadState.ERROR->{Text(zText("রেকর্ড লোড হয়নি।","Could not load record."));AuthReferenceLink(zText("আবার চেষ্টা","Retry"),vm::loadCookie)}
                MarketReadState.READY->s.cookie?.let{record->
                    Text(zText("বিশ্লেষণ কুকি: ","Analytics cookies: ")+if(record.analyticsAllowed)zText("অনুমোদিত","Allowed")else zText("অনুমোদিত নয়","Not allowed"))
                    Text(zText("বিপণন কুকি: ","Marketing cookies: ")+if(record.marketingAllowed)zText("অনুমোদিত","Allowed")else zText("অনুমোদিত নয়","Not allowed"))
                    Text(zText("রেকর্ডের সময়: ","Recorded at: ")+lang.digits(dhakaPolicyDate(record.consentedAt,true,prefer)))
                }
            }
            AuthReferenceStatus(zText("এই রেকর্ডটি নেটিভ স্টোরেজের অনুমতি বা নতুন নীতিতে সম্মতির প্রমাণ নয়। সংস্করণ-নির্ভর সংরক্ষণ নিশ্চিত না হওয়ায় এখানে পরিবর্তন পাঠানো যাচ্ছে না।","This record is not native storage permission or acceptance of a new policy. Changes are not filed here until version-aware storage is confirmed."),isError=false)
        }
        if(route.faqOnly||route in setOf(MarketPolicyRoute.RETURN,MarketPolicyRoute.SHIPPING,MarketPolicyRoute.PAYMENT,MarketPolicyRoute.WHOLESALE,MarketPolicyRoute.COOKIE,MarketPolicyRoute.DMCA)){
            Text(zText("প্রকাশিত সাধারণ প্রশ্ন","Published FAQs"),fontWeight=FontWeight.Bold,fontSize=16.sp)
            when(s.faqState){
                MarketReadState.LOADING->LinearProgressIndicator(Modifier.fillMaxWidth())
                MarketReadState.ERROR->{AuthReferenceStatus(zText("সাধারণ প্রশ্ন লোড হয়নি।","FAQs could not be loaded."));AuthReferenceLink(zText("আবার চেষ্টা","Retry"),vm::load)}
                else->if(s.faqs.isEmpty())Text(zText("প্রকাশিত প্রশ্ন নেই।","No published FAQs."))else s.faqs.forEach{faq->
                    key(faq.id){
                        var expanded by remember{mutableStateOf(false)}
                        Surface(shape=RoundedCornerShape(12.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()){
                            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                                TextButton({expanded=!expanded},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(faq.question(prefer),fontWeight=FontWeight.SemiBold)}
                                if(expanded){if(prefer&&!faq.hasBengali())Text("মূল ইংরেজি উত্তর");Text(faq.answer(prefer))}
                            }
                        }
                    }
                }
            }
        }
        val links=when(route){
            MarketPolicyRoute.RETURN->listOf(Triple("return-process","রিটার্নের ধাপ","Return process"),Triple("non-returnable","ফেরত অযোগ্য পণ্য","Non-returnable items"),Triple("return-faq","রিটার্নের প্রশ্ন","Return FAQ"))
            MarketPolicyRoute.RETURN_PROCESS,MarketPolicyRoute.NON_RETURNABLE->listOf(Triple("my-orders","অর্ডার থেকে যোগ্যতা যাচাই","Check eligibility from order"),Triple("refund-status","রিফান্ডের অবস্থা","Refund status"))
            MarketPolicyRoute.SHIPPING->listOf(Triple("international-shipping","আন্তর্জাতিক শিপিং","International shipping"),Triple("shipping-policy-detail","শিপিং শর্ত বিস্তারিত","Shipping details"),Triple("shipping-calculator","বর্তমান শিপিং খরচ","Shipping calculator"))
            MarketPolicyRoute.INTERNATIONAL,MarketPolicyRoute.SHIPPING_DETAIL->listOf(Triple("shipping-calculator","বর্তমান শিপিং খরচ","Shipping calculator"),Triple("import-export-tracker","আমদানি–রপ্তানি ট্র্যাক","Import/export tracking"))
            MarketPolicyRoute.PAYMENT->listOf(Triple("payment-methods-detail","পেমেন্ট মাধ্যমের বিবরণ","Payment methods guide"),Triple("payment-faq","পেমেন্টের প্রশ্ন","Payment FAQ"))
            MarketPolicyRoute.PAYMENT_DETAIL->listOf(Triple("my-orders","অর্ডারের পেমেন্ট দেখুন","View order payment"),Triple("refund-status","রিফান্ডের অবস্থা","Refund status"))
            MarketPolicyRoute.WHOLESALE->listOf(Triple("wholesale-agreement","পাইকারি চুক্তি","Wholesale agreement"),Triple("wholesale-faq","পাইকারি কেনার সাধারণ প্রশ্ন","Wholesale FAQ"))
            MarketPolicyRoute.AGREEMENT->listOf(Triple("bulk-pricing","পরিমাণভিত্তিক মূল্য","Bulk pricing"),Triple("bulk-order","বাল্ক অর্ডার","Bulk order"))
            MarketPolicyRoute.COOKIE->listOf(Triple("cookie-preferences","কুকি ও সংরক্ষণের পছন্দ","Cookie/storage preferences"),Triple("cookie-faq","কুকি সাধারণ প্রশ্ন","Cookie FAQ"))
            MarketPolicyRoute.COOKIE_PREFERENCES->listOf(Triple("privacy-settings","গোপনীয়তা সেটিংস","Privacy settings"),Triple("cache-settings","ক্যাশ সেটিংস","Cache settings"))
            MarketPolicyRoute.DMCA->listOf(Triple("dmca-submit","স্বত্ব অভিযোগ জমার তথ্য","Copyright filing information"),Triple("dmca-faq","স্বত্ব অভিযোগের প্রশ্ন","Copyright FAQ"))
            MarketPolicyRoute.DMCA_SUBMIT->listOf(Triple("submit-ticket","সাধারণ সহায়তা টিকিট","General support ticket"))
            else->emptyList()
        }
        links.forEach{(page,bn,en)->AuthReferenceLink(lang.choose(bn,en),{openPage(page,if(page=="payment-methods-detail")"mode=policy"else "")})}
    }
}
