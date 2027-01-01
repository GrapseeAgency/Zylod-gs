package com.zylod.wholesale.ui.finance

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.AccountRow
import com.zylod.wholesale.ui.theme.*

@Composable internal fun CreditAvailabilityScreen(score:Boolean,page:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val root=if(score)"119" else "120";var sub by remember(score,query){mutableStateOf(0)}
 val vm:CreditAvailabilityViewModel=viewModel(key="native-credit-availability-"+page){CreditAvailabilityViewModel(ctx)}
 val raw by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm,score,query){
    val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences(CreditCacheKeys.PREFS,Context.MODE_PRIVATE)
    // Old releases cached credit lines and scores without an account or disposition. Never deserialize those across a sign-in.
    cfg.edit().remove(CreditCacheKeys.CREDIT_LIMIT).remove(CreditCacheKeys.CREDIT_SCORE).apply()
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,key->if(key=="auth_token"||key=="native_base_url"){sub=0;if(query.isBlank())vm.read(score)}}
    auth.registerOnSharedPreferenceChangeListener(listener);cfg.registerOnSharedPreferenceChangeListener(listener);if(query.isBlank())vm.read(score)
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(listener);cfg.unregisterOnSharedPreferenceChangeListener(listener);vm.leave()}
 }
 val state=if(query.isNotBlank())CreditAvailability.Hidden else if(raw==CreditAvailability.Unavailable&&!vm.live())CreditAvailability.Loading else raw
 val title=if(score)t("ক্রেডিট স্কোর","Credit score") else t("ক্রেডিট সীমা","Credit limit")
 val headline=if(score)t("ক্রেডিট যোগ্যতার সারাংশ","Credit eligibility summary")else t("উপলভ্য ও ব্যবহৃত ক্রেডিট","Available and used credit")
 val sub1=if(score)t("স্কোরের উৎস","Score source") else t("ক্রেডিট সীমার হিসাব","Credit limit statement")
 val sub2=if(score)t("স্কোর অনুপলভ্য","Score unavailable")else t("ক্রেডিট ব্যবহারের শর্ত","Credit terms")
 val unknown=t("যাচাইকৃত তথ্য নেই","No verified record");val back={if(sub!=0)sub=0 else onBack?.invoke();Unit}
 BackHandler(sub!=0,onBack=back)
 fun act(){when{state==CreditAvailability.Login->open("login","");state==CreditAvailability.Hidden||state==CreditAvailability.Denied->back()
    state!=CreditAvailability.Unavailable->vm.read(score);sub!=0->back();score->open("credit-limit","");else->open("help-center","")}}
 val label=when{state==CreditAvailability.Login->t("প্রবেশ করুন","Sign in");state in setOf(CreditAvailability.Hidden,CreditAvailability.Denied)->t("ফিরে যান","Go back")
    state!=CreditAvailability.Unavailable->t("আবার পড়ুন","Read again");sub!=0->t("ফিরে যান","Go back");score->t("ক্রেডিট সীমা","Credit limit");else->t("সহায়তা কেন্দ্র","Help center")}
 key(page,sub){AuthReferenceFrame(title,back,label,::act,busy=state==CreditAvailability.Loading){
    Text(if(sub==0)headline else if(sub==1)sub1 else sub2,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    if(state!=CreditAvailability.Unavailable){Text(when(state){
       CreditAvailability.Login->t("নিজের ক্রেডিট সেবার অবস্থা দেখতে প্রবেশ করুন।","Sign in to see your credit service status.")
       CreditAvailability.Loading->t("সেবার বর্তমান অবস্থা যাচাই হচ্ছে।","Checking current service status.")
       CreditAvailability.Denied->t("এই রেকর্ড দেখার অনুমতি নেই।","You cannot access this record.")
       CreditAvailability.Hidden->t("নির্দিষ্ট ক্রেডিট রেকর্ড পাওয়া যায়নি।","The specified credit record was not found.")
       CreditAvailability.Unverified->t("এই উত্তরে যাচাইকৃত উৎস বা চুক্তির প্রমাণ নেই। কোনো স্কোর বা ঋণসীমা দেখানো হচ্ছে না।","The response does not establish a verified source or agreement. No score or facility is shown.")
       CreditAvailability.Limited->t("কিছুক্ষণ পরে আবার যাচাই করুন।","Wait before checking again.")
       else->t("সেবার অবস্থা পড়া যায়নি। পুরোনো স্কোর বা ঋণসীমা দেখানো হয়নি।","Could not read the service status. No old score or credit line is shown.")
    },modifier=Modifier.testTag("credit-status-"+state.name.lowercase()));return@AuthReferenceFrame}
    Surface(Modifier.fillMaxWidth().testTag("credit-"+root+"-"+sub),shape=RoundedCornerShape(12.dp),color=MaterialTheme.colorScheme.surfaceVariant){
       Column(Modifier.padding(14.dp)){Text(t("অনলাইন বাণিজ্যিক ক্রেডিট এখন চালু নেই","Online trade credit is unavailable"),fontWeight=FontWeight.Bold)
          Text(t("এটি আপনার আবেদন প্রত্যাখ্যান বা বকেয়া থাকার ঘোষণা নয়।","This does not mean an application was rejected or that you owe money."),style=MaterialTheme.typography.bodySmall)}}
    when{
       score&&sub==0->{EvidenceCard{EvidenceFact(t("স্কোর","Score"),unknown);HorizontalDivider();EvidenceFact(t("পেমেন্ট ইতিহাস","Payment history"),t("স্কোরের হিসাব নয়","Not a credit score"));HorizontalDivider();EvidenceFact(t("যোগ্যতা","Eligibility"),t("অনুমোদন নথিভুক্ত নেই","No approval recorded"))}}
       score&&sub==1->{EvidenceCard{EvidenceFact(t("মূল্যায়নকারী","Scoring provider"),unknown);HorizontalDivider();EvidenceFact(t("সম্মতি","Consent"),unknown);HorizontalDivider();EvidenceFact(t("শেষ মূল্যায়ন","Last assessed"),unknown)}
          Text(t("এই পেজ খুললে সম্মতি, আবেদন বা ঋণ অনুমোদন হয় না।","Opening this page does not provide consent, submit an application or approve credit."))}
       score->{EvidenceCard{EvidenceFact(t("যাচাইকৃত স্কোর","Verified score"),t("পাওয়া যায়নি","Unavailable"));HorizontalDivider();EvidenceFact(t("বিকল্প","Alternative"),t("অর্ডারে প্রযোজ্য সাধারণ পেমেন্ট","Normal payment methods eligible for the order"))}
          AccountRow(t("পেমেন্ট পদ্ধতি","Payment methods"),null,"ReceiptLong","credit-methods"){open("payment-method","")}}
       sub<2->{EvidenceCard{EvidenceFact(t("অনুমোদিত সীমা","Approved line"),unknown);HorizontalDivider();EvidenceFact(t("ব্যবহৃত","Used"),unknown);HorizontalDivider();EvidenceFact(t("উপলভ্য","Available"),unknown);HorizontalDivider();EvidenceFact(t("পরিশোধের তারিখ","Due date"),unknown)}
          if(sub==1)Text(t("ওয়ালেটের টাকা, পুরোনো রেকর্ড বা অর্ডারের মোট মূল্য ব্যবহারযোগ্য ঋণ নয়।","Wallet balances, historical rows and booked orders are not available credit."))}
       else->{EvidenceCard{EvidenceFact(t("সুদ বা ফি","Interest or fees"),t("যাচাইকৃত চুক্তি নেই","No verified agreement"));HorizontalDivider();EvidenceFact(t("পরিশোধ","Repayment"),t("প্রকাশিত সময়সূচি নেই","No documented schedule"))}
          Text(t("এই পেজে আবেদন, সীমা বৃদ্ধি বা চেকআউটে ঋণ দিয়ে পরিশোধ চালু করা যায় না। বিদ্যমান চুক্তির প্রশ্ন থাকলে সহায়তা নিন।","You cannot apply, request an increase or spend credit at checkout here. For an existing arrangement, contact support."))
          AccountRow(t("সহায়তা নিন","Get help"),null,"Info","credit-help"){open("help-center","")}}
    }
    if(sub==0){AccountRow(sub1,null,"ReceiptLong","credit-sub-1"){sub=1};AccountRow(sub2,null,"Info","credit-sub-2"){sub=2}}
 }}
}
