package com.zylod.wholesale.ui.account
import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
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
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import kotlinx.serialization.json.*

private fun privacyLabel(field:String,l:ZylodLanguage)=when(field){"profileVisibility"->l.choose("প্রোফাইল দৃশ্যমানতার পছন্দ","Profile visibility preference");"showEmail"->l.choose("ইমেইল দেখানোর পছন্দ","Email display preference");else->l.choose("ফোন দেখানোর পছন্দ","Phone display preference")}
private fun privacyValue(v:JsonElement,l:ZylodLanguage):String=when(v){JsonPrimitive(true)->l.choose("চালু","On");JsonPrimitive(false)->l.choose("বন্ধ","Off");JsonPrimitive("public")->l.choose("সবার জন্য","Public");JsonPrimitive("buyers")->l.choose("ক্রেতাদের জন্য","Buyers");JsonPrimitive("private")->l.choose("ব্যক্তিগত","Private");else->l.choose("অন্যান্য আগের মান","Other recorded value")}
private fun privacySource(src:String,l:ZylodLanguage)=when(src){"owner_selected"->l.choose("নিজে বেছে নিয়েছেন","Owner selected");"legacy_explicit"->l.choose("আগের নথিতে এই পছন্দের প্রমাণ আছে","Earlier choice recorded");"legacy_unattributed"->l.choose("আগের মান, পছন্দদাতা অনিশ্চিত","Earlier value, source unclear");else->l.choose("প্ল্যাটফর্মের প্রাথমিক মান","Platform default")}
@Composable fun PrivacySettingsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:DisplayPrivacyViewModel=viewModel(key="owner-display-093"){DisplayPrivacyViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val sec=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val o=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
  sec.registerOnSharedPreferenceChangeListener(o);cfg.registerOnSharedPreferenceChangeListener(o);vm.load();onDispose{sec.unregisterOnSharedPreferenceChangeListener(o);cfg.unregisterOnSharedPreferenceChangeListener(o)}}
 val v=s.view?.takeIf{vm.active()};var panel by rememberSaveable(v?.ownerId){mutableStateOf("root")};var field by rememberSaveable(v?.ownerId){mutableStateOf("profileVisibility")};var draft by remember(v?.ownerId){mutableStateOf<JsonElement?>(null)};var basis by remember(v?.ownerId){mutableStateOf<DisplayState?>(null)}
 val active=v?.fields?.get(field);fun choose(k:String){val old=v?.fields?.get(k)?:return;field=k;draft=old.value;basis=old;panel="choice"}
 fun back(){when(panel){"review"->panel="choice";"root"->onBack?.invoke();else->panel="root"}};BackHandler(enabled=panel!="root"){back()}
 val stale=basis!=null&&active!=null&&basis!=active
 val action=when{s.busy->t("পড়া হচ্ছে","Loading");s.guest->t("প্রবেশ করুন","Sign in");v==null->t("আবার পড়ুন","Try again");s.receipt!=null->t("বর্তমান মান দেখুন","View current settings");s.frozen!=null->t("আগের রসিদ দেখুন","Check original receipt");panel=="choice"->t("পর্যালোচনা করুন","Review choice");panel=="review"->if(stale)t("নতুন মান নিয়ে আবার দেখুন","Review current value")else t("শুধু এই পছন্দ সংরক্ষণ","Save only this preference");panel=="root"->t("দৃশ্যমানতার পছন্দ বাছুন","Choose visibility preference");else->t("ফিরে যান","Back")}
 AuthReferenceFrame(t("গোপনীয়তা সেটিংস","Privacy settings"),{back()},action,{
  when{s.guest->openPage("login","");v==null->vm.load();s.receipt!=null->{vm.done();panel="root";draft=null;basis=null};s.frozen!=null->vm.recover();panel=="root"->choose("profileVisibility");panel=="choice"->{basis=active;panel="review"};panel=="review"->{val old=basis;val next=draft;if(stale){basis=active;panel="choice"}else if(old!=null&&next!=null)vm.submit(DisplayCmd(v.ownerId,field,old,next,true))};else->back()}
 },enabled=!s.busy&&(panel !in setOf("choice","review")||v==null||s.frozen!=null||draft?.let{validDisplayField(field,it,true)}==true),busy=s.busy,onMore=if(v!=null&&panel=="root"&&s.frozen==null)({panel="more"})else null){
 when{
  s.busy->Text(t("আপনার পছন্দ পড়া হচ্ছে…","Reading your settings…"))
  s.guest->Text(t("নিজের ডেটা ও গোপনীয়তার পছন্দ দেখতে প্রবেশ করুন।","Sign in to see your own data and privacy preferences."))
  v==null->Text(t("বর্তমান পছন্দ পড়া যায়নি। কোনো নতুন মান অনুমান করা হয়নি।","Could not read the current settings. No defaults were assumed."))
  s.receipt!=null->{val rec=s.receipt!!;Text(t("মূল পছন্দের রসিদ","Original preference receipt"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("privacy-original"));ProfileCard{ProfileFact(privacyLabel(rec.field,l),privacyValue(rec.result.value,l));Text(rec.id);if(s.issue!="current_unavailable")v.fields[rec.field]?.let{ProfileFact(t("এখন নথিভুক্ত","Currently recorded"),privacyValue(it.value,l))}};Text(t("এতে ফোন বা ইমেইল প্রকাশিত হয়নি, দোকান বা সার্চ ফলও সরেনি।","This did not publish your phone/email, hide a storefront, or change search results."))}
  s.frozen!=null->{Text(t("জমার ফল নিশ্চিত নয়। একই মূল রসিদ পড়ুন।","The result is uncertain. Check the original receipt."));if(s.missing)OutlinedButton(onClick=vm::retry){Text(t("রসিদ এখনো নেই: একই পছন্দ আবার পাঠান","No receipt yet: retry identical choice"))}}
  panel=="review"->{Text(t("সংরক্ষণের আগে পর্যালোচনা","Review before saving"),fontWeight=FontWeight.Bold);ProfileCard{Text(privacyLabel(field,l));basis?.let{ProfileFact(t("পর্যালোচিত মান","Reviewed value"),privacyValue(it.value,l)+" · "+privacySource(it.source,l))};draft?.let{ProfileFact(t("নতুন মান","Proposed value"),privacyValue(it,l))};if(stale&&active!=null)ProfileFact(t("বর্তমান মান বদলেছে","Current value changed"),privacyValue(active.value,l))}
   Text(t("শুধু আপনার অ্যাকাউন্টে এই পছন্দ নথিভুক্ত হবে। প্রকাশিত ব্যবসা গোপন বা সার্চ থেকে বাদ যাবে না। ব্যক্তিগত যোগাযোগও প্রকাশ করা হবে না।","Only this account preference is recorded. It does not suppress a published business or search listing, or publish private contact information."))}
  panel=="choice"->{Text(privacyLabel(field,l),fontWeight=FontWeight.Bold);active?.let{ProfileFact(t("বর্তমান উৎস","Current source"),privacySource(it.source,l))}
   val options=if(field=="profileVisibility")visibilityChoices.map(::JsonPrimitive)else listOf(JsonPrimitive(false),JsonPrimitive(true))
   for(opt in options){Surface(onClick={draft=opt},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("privacy-choice-"+opt.content),shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,if(draft==opt)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){Row(Modifier.padding(8.dp),verticalAlignment=Alignment.CenterVertically){RadioButton(draft==opt,null);Text(privacyValue(opt,l))}}}}
  panel=="more"->{for(k in displayKeys)AccountRow(privacyLabel(k,l),null,"Settings","privacy-field-"+k){choose(k)};AccountRow(t("প্রকাশিত গোপনীয়তা নীতি","Published privacy policy"),null,"FileText","privacy-policy"){openPage("privacy-policy","")}}
  panel=="personalization"->{Text(t("ব্যক্তিগতকৃত সাজেশন","Personalized suggestions"),fontWeight=FontWeight.Bold);Text(t("ব্যক্তিগত সাজেশন চালু বা বন্ধ করার যাচাইকৃত অ্যাকাউন্ট নিয়ন্ত্রণ নেই। অকার্যকর সুইচ দেখানো হচ্ছে না।","There is no verified account control for personalized suggestions. No ineffective switch is shown."))}
  else->{Text(t("আপনার তথ্যের নিয়ন্ত্রণ","Your data controls"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);val current=v.fields.getValue("profileVisibility")
   AccountRow(privacyLabel("profileVisibility",l),privacyValue(current.value,l)+" · "+privacySource(current.source,l),"Shield","privacy-visibility"){choose("profileVisibility")}
   AccountRow(t("ব্যক্তিগতকৃত সাজেশন","Personalized suggestions"),t("কী নিয়ন্ত্রণ করা যায় দেখুন","See what is available"),"Info","privacy-personalization"){panel="personalization"}
   AccountRow(t("মার্কেটিং বার্তা","Marketing messages"),t("পুশ, ইমেইল ও ইনবক্সের সম্মতি আলাদা","Separate push, email and inbox choices"),"Bell","privacy-marketing"){openPage("notification-categories","")}
   AccountRow(t("ডেটা ব্যবহারের পছন্দ","Data usage preferences"),t("ওয়েব কুকি ও অ্যাপ স্টোরেজ আলাদা","Web cookies and native app storage are separate"),"Settings","privacy-cookie"){openPage("cookie-preferences","")}
   AccountRow(t("আমার ডেটা ও অধিকার","My data and rights"),t("অনুরোধ জমা দিন বা পুরনো অবস্থা পড়ুন","File a request or read its history"),"FileText","privacy-rights"){openPage("data-rights","")}}
 }
 if(s.issue=="storage")Text(t("মূল রসিদের কী রাখা যায়নি। জমা পাঠানো হয়নি।","Could not save the original key. Nothing was sent."))
 }
}
