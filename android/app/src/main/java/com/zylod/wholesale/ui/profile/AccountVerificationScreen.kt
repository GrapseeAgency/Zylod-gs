package com.zylod.wholesale.ui.profile
import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.ZylodLanguage

private fun contactRecord(x:String,l:ZylodLanguage)=when(x){"verified"->l.choose("যাচাইকৃত","Verified");"unverified"->l.choose("যাচাই হয়নি","Unverified");else->l.choose("নথিভুক্ত নেই","Not recorded")}
private fun docName(k:String,l:ZylodLanguage)=when(k){"trade_license"->l.choose("ট্রেড লাইসেন্স","Trade license");"tin_certificate"->l.choose("টিআইএন সনদ","TIN certificate");"nid_front"->l.choose("জাতীয় পরিচয়পত্রের সামনের অংশ","National ID front");else->l.choose("ব্যাংক বিবরণী","Bank statement")}
private fun docState(d:DocumentEvidence?,l:ZylodLanguage):String=when{
 d==null||d.source=="not_recorded"->l.choose("নথিভুক্ত নেই","Not recorded")
 d.source=="ambiguous_latest"->l.choose("একই সময়ে একাধিক রেকর্ড; সর্বশেষ অবস্থা অনিশ্চিত","Multiple records at the latest time; status undetermined")
 else->when(d.status){"verified"->l.choose("মার্কেটপ্লেস যাচাই করেছে","Reviewed as verified by marketplace");"pending"->l.choose("অপেক্ষমাণ","Pending");"under_review"->l.choose("পর্যালোচনাধীন","Under review");"rejected"->l.choose("প্রত্যাখ্যাত","Rejected");else->l.choose("অন্য অবস্থা নথিভুক্ত","Other recorded status")}
}
@Composable internal fun AccountVerificationScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,start:String="main"){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:AccountVerificationViewModel=viewModel(key="verified-record-098"){AccountVerificationViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val sec=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val obs=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
  sec.registerOnSharedPreferenceChangeListener(obs);cfg.registerOnSharedPreferenceChangeListener(obs);vm.load();onDispose{sec.unregisterOnSharedPreferenceChangeListener(obs);cfg.unregisterOnSharedPreferenceChangeListener(obs)}}
 val e=s.evidence?.takeIf{vm.active()};var panel by rememberSaveable(start,e?.ownerId){mutableStateOf(start)};var selected by rememberSaveable(start,e?.ownerId){mutableStateOf("trade_license")}
 var proofParent by rememberSaveable(start,e?.ownerId){mutableStateOf(start)}
 fun back(){when{panel=="detail"->panel="proof";panel=="proof"->panel=proofParent;panel!=start->panel=start;else->onBack?.invoke()}};BackHandler(enabled=panel!=start){back()}
 val sr=e?.supplierReview;val doc=sr?.documents?.singleOrNull{it.type==selected}
 val action=when{s.guest->t("প্রবেশ করুন","Sign in");s.loading->t("পড়া হচ্ছে","Loading");e==null->t("আবার পড়ুন","Read again");panel!="main"->t("ফিরে যান","Back");e.role in setOf("buyer","supplier")->t("ব্যবসার তথ্য","Business information");else->t("শর্ত ও প্রমাণ দেখুন","Review evidence")}
 AuthReferenceFrame(t("যাচাইকরণ ব্যাজ","Verification status"),{back()},action,{
  when{s.guest->openPage("login","");e==null->vm.load();panel!="main"->back();e.role in setOf("buyer","supplier")->openPage("business-profile","");else->panel="criteria"}
 },enabled=!s.loading,busy=s.loading,onMore=if(e!=null&&panel=="main")({panel="menu"})else null){
  when{
   s.loading->Text(t("নিজস্ব হিসাবের রেকর্ড পড়া হচ্ছে…","Reading your account records…"))
   s.guest->Text(t("এই তথ্য শুধু নিজের অ্যাকাউন্টে দেখা যায়।","These records require your own signed-in account."))
   e==null->Text(t("বর্তমান যাচাইয়ের রেকর্ড পড়া যায়নি। পুরনো ব্যাজ দেখানো হচ্ছে না।","Current verification records could not be read. No stale badge is displayed."))
   panel=="menu"->{AccountRow(t("ব্যাজ পাওয়ার শর্ত","Verification criteria"),null,"ListChecks","verification-criteria"){panel="criteria"};AccountRow(t("যাচাইয়ের প্রমাণ ও অবস্থা","Verification evidence and status"),null,"Shield","verification-evidence"){proofParent=start;panel="proof"}}
   panel=="criteria"->{Text(t("ব্যাজ পাওয়ার শর্ত","Verification criteria"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);ProfileCard{ProfileFact(t("অ্যাকাউন্টের ধরন","Account role"),roleLabel(e.role));ProfileFact(t("পরিচয়","Identity"),t("যোগাযোগ ও নথির যাচাই আলাদা","Contact and document checks are separate"));ProfileFact(t("ব্যবসা","Business"),if(e.role=="supplier")t("সরবরাহকারী পর্যালোচনার রেকর্ড প্রযোজ্য","Supplier review records apply")else t("সরবরাহকারীর অনুমোদন প্রযোজ্য নয়","Supplier approval does not apply"));ProfileFact(t("পরবর্তী ধাপ","Next step"),t("নথিভুক্ত অবস্থা দেখুন","Check the recorded status"))}
    AccountRow(t("যাচাইয়ের প্রমাণ","Verification evidence"),null,"Shield","verification-open-proof"){proofParent="criteria";panel="proof"};Text(t("বিক্রির অঙ্ক, সুবিধা বা স্তরকে এই রেকর্ড ব্যাজ দেয় না।","These records do not confer a sales tier, benefits or rank."))}
   panel=="proof"->{Text(t("যাচাইয়ের প্রমাণ ও অবস্থা","Verification evidence and status"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    if(sr==null){ProfileCard{ProfileFact(t("নথি","Documents"),t("এই অ্যাকাউন্টে সরবরাহকারী নথির রেকর্ড নেই","No supplier document record for this account"));ProfileFact(t("ইমেইল","Email"),contactRecord(e.contacts.email,l));ProfileFact(t("ফোন","Phone"),contactRecord(e.contacts.phone,l))}}
    else{sr.documents.forEach{d->AccountRow(docName(d.type,l),docState(d,l),"FileText","verification-doc-"+d.type){selected=d.type;panel="detail"}}}
    Text(t("কোনো নথি খোলা বা আপলোড করা হয়নি।","No private file was opened or uploaded."))}
   panel=="detail"&&doc!=null->{Text(docName(doc.type,l),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);ProfileCard{ProfileFact(t("অবস্থা","Status"),docState(doc,l));verificationDhakaTime(doc.recordedAt)?.let{ProfileFact(t("নথিভুক্ত (ঢাকা)","Recorded (Dhaka)"),l.digits(it))};verificationDhakaTime(doc.reviewedAt)?.let{ProfileFact(t("পর্যালোচনা (ঢাকা)","Reviewed (Dhaka)"),l.digits(it))};ProfileFact(t("ব্যক্তিগত ফাইল রেফারেন্স","Private file reference"),if(doc.privateReferenceRecorded)t("নথিভুক্ত, ফাইল পড়া হয়নি","Recorded, file not opened")else t("নথিভুক্ত নেই","Not recorded"));ProfileFact(t("ইস্যুকারীর যাচাই / মেয়াদ","Issuer verification / expiry"),t("প্রমাণ নেই","No evidence"))}}
   else->{Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(12.dp)){Surface(shape=RoundedCornerShape(17.dp),color=if(sr?.approvalRecorded==true)MaterialTheme.colorScheme.tertiaryContainer else MaterialTheme.colorScheme.surfaceVariant){Icon(ZylodIcons.glyph("Shield"),null,modifier=Modifier.padding(14.dp).size(28.dp))};Text(t("ব্যবসার যাচাইকরণ অবস্থা","Business verification status"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
    ProfileCard{ProfileFact(t("ইমেইল","Email"),contactRecord(e.contacts.email,l));ProfileFact(t("ফোন","Phone"),contactRecord(e.contacts.phone,l));if(sr!=null){ProfileFact(t("সরবরাহকারী পর্যালোচনা","Supplier review"),supplierReviewLabel(sr.status));ProfileFact(t("ট্রেড লাইসেন্স","Trade license"),docState(sr.documents.singleOrNull{it.type=="trade_license"},l));verificationDhakaTime(sr.approvedAt)?.let{ProfileFact(t("অনুমোদন নথিভুক্ত (ঢাকা)","Approval recorded (Dhaka)"),l.digits(it))}}
     ProfileFact(t("ব্যবসার ঠিকানা যাচাই","Business address verification"),t("নথিভুক্ত প্রমাণ নেই","No recorded evidence"))}
    AccountRow(t("ব্যাজ পাওয়ার শর্ত","Verification criteria"),null,"ListChecks","verification-criteria"){panel="criteria"};AccountRow(t("যাচাইয়ের প্রমাণ ও অবস্থা","Verification evidence and status"),null,"Shield","verification-evidence"){proofParent=start;panel="proof"}
    Text(t("এটি মার্কেটপ্লেসের রেকর্ড, সরকারি পরিচয় বা লাইসেন্স ইস্যুকারীর সনদ নয়।","This is the marketplace record, not proof from a government or licensing authority."),modifier=Modifier.testTag("verification-record-source"))
   }
  }
 }
}
