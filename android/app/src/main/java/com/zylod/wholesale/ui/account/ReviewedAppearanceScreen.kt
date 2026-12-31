package com.zylod.wholesale.ui.account
import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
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
import com.zylod.wholesale.ui.profile.AccountRow
import com.zylod.wholesale.ui.profile.ProfileCard
import com.zylod.wholesale.ui.profile.ProfileFact
import com.zylod.wholesale.ui.theme.*
import kotlinx.coroutines.launch

@Composable private fun appearanceName(v:String):String{val t=LocalZylodLanguage.current::choose;return when(v){
 "bn"->t("বাংলা","Bangla");"en"->t("ইংরেজি","English");"dark"->t("গাঢ়","Dark");"light"->t("হালকা","Light");"system"->t("সিস্টেম অনুযায়ী","Use system setting");else->t("অজানা","Unknown")
}}
@Composable internal fun ReviewedAppearanceScreen(kind:AppearanceKind,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val lang=LocalZylodLanguage.current;val t=lang::choose;val language=kind==AppearanceKind.LANGUAGE
 val mode by ThemeController.mode.collectAsStateWithLifecycle();val current=if(language)lang.code else ThemeController.toWire(mode)
 val vm:DeviceAppearanceViewModel=viewModel(key="device-appearance-"+kind.name){DeviceAppearanceViewModel(ctx,kind)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
   val l=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
   cfg.registerOnSharedPreferenceChangeListener(l);sec.registerOnSharedPreferenceChangeListener(l);vm.load()
   onDispose{cfg.unregisterOnSharedPreferenceChangeListener(l);sec.unregisterOnSharedPreferenceChangeListener(l)}}
 var draft by rememberSaveable(kind){mutableStateOf(current)};var panel by rememberSaveable(kind){mutableStateOf("main")};var saving by remember{mutableStateOf(false)}
 var localReceipt by rememberSaveable(kind){mutableStateOf<String?>(null)};var localError by remember{mutableStateOf(false)}
 var remoteReview by remember(s.owner){mutableStateOf<AccountAppearance?>(null)};val sc=rememberCoroutineScope()
 fun back(){if(saving)return;when(panel){"review"->panel=if(language)"choose"else "main";"sync-review"->panel="account";"choose","dark","light","more","account"->panel="main";else->onBack?.invoke()}}
 BackHandler(panel!="main"||saving){back()}
 val title=if(language)t("ভাষা","Language")else t("থিম","Theme")
 val label=when(panel){"review"->t("নিশ্চিত করে সংরক্ষণ","Confirm and save");"choose"->t("নির্বাচন করুন","Choose");"dark","light","more"->t("ফিরে যান","Back");"account"->if(s.receipt!=null)t("বর্তমান মান আবার পড়ুন","Read current setting")else if(s.pending!=null)t("মূল রসিদ খুঁজুন","Check original receipt")else if(s.remote!=null&&s.owner!=null)t("অ্যাকাউন্টের জন্য পর্যালোচনা","Review for account")else if(s.guest)t("লগইন","Sign in")else t("আবার পড়ুন","Read again");"sync-review"->t("শুধু এই পছন্দটি অ্যাকাউন্টে রাখুন","Save only this account preference");else->if(language)t("ভাষা সংরক্ষণ","Save language")else t("থিম সংরক্ষণ","Save theme")}
 AuthReferenceFrame(title,{back()},label,{
   when(panel){
    "review"->{saving=true;sc.launch{try{if(vm.applyDevice(draft)){localReceipt=draft;localError=false;panel="main"}else localError=true}finally{saving=false}}}
    "choose"->panel="review";"dark","light","more"->back()
    "account"->{val remote=s.remote;if(s.receipt!=null)vm.done()else if(s.pending!=null)vm.recover()else if(s.guest)openPage("login","")else if(s.owner!=null&&remote!=null&&vm.active()){remoteReview=remote;panel="sync-review"}else vm.load()}
    "sync-review"->{val prior=remoteReview;val owner=s.owner;if(prior!=null&&owner!=null&&vm.active()){vm.sync(owner,prior,current);panel="account"}else{remoteReview=null;panel="account"}}
    else->panel="review"
   }
 },enabled=!saving&&(panel !in listOf("account","sync-review")||!s.busy),onMore=if(panel=="main")({panel="more"})else null){
   if(saving)LinearProgressIndicator(Modifier.fillMaxWidth())
   if(localError)Text(t("ডিভাইসে সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।","Could not save on this device. Try again."),color=MaterialTheme.colorScheme.error)
   when(panel){
    "more"->{AccountRow(t("অ্যাকাউন্টের পছন্দ","Account preference"),t("এই ডিভাইসের পছন্দ থেকে আলাদা।","Separate from this device."),"User","appearance-account"){panel="account"}
      if(language)AccountRow(t("ভাষা নির্বাচন","Language selection"),null,"Languages","appearance-open-choice"){panel="choose"}}
    "account"->{Text(t("অ্যাকাউন্টে রাখা মান","Account setting"),fontWeight=FontWeight.Bold)
      if(s.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
      if(s.guest)Text(t("এই ডিভাইসে ভাষা ও থিম বেছে নিতে লগইন লাগে না। অ্যাকাউন্টের পছন্দ দেখতে লগইন করুন।","Device language and theme do not need login. Sign in to see the account setting."))
      s.remote?.takeIf{vm.active()}?.let{r->ProfileFact(t("সার্ভারে বর্তমান","Current on server"),appearanceName(r.value));Text(when(r.source){"owner_selected"->t("এই সেটিংস আপনি বেছে নিয়েছেন।","You selected this specific account setting.");"legacy_explicit"->t("এই নির্দিষ্ট পছন্দের আগের নথি আছে।","There is an earlier record of this specific choice.");"legacy_unattributed"->t("আগের মান আছে, কে বেছে নিয়েছেন নিশ্চিত নয়।","An earlier value exists; who selected it is unknown.");else->t("এটি প্ল্যাটফর্মের প্রাথমিক মান, আপনার সংরক্ষিত পছন্দ নয়।","This is a platform default, not your saved choice.")})}
      s.receipt?.takeIf{vm.active()}?.let{ack->ProfileCard{Text(t("মূল জমার রসিদ","Original filing receipt"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("appearance-original"));ProfileFact(t("তখন সংরক্ষিত মান","Value at filing"),appearanceName(ack.result.value));Text(ack.id);Text(t("এই জমায় ডিভাইসের পছন্দ বদলায়নি।","This filing did not change a device preference."))}}
      if(s.missing&&s.pending!=null&&s.receipt==null)OutlinedButton(onClick=vm::retry){Text(t("রসিদ এখনো নেই: একই জমা আবার পাঠান","No receipt yet: retry identical filing"))}
      ProfileFact(t("এই ডিভাইসে","This device"),appearanceName(current))
      val message=when{!vm.active()||s.guest->null;s.receipt!=null->t("সার্ভার এই পছন্দটি সংরক্ষণ নিশ্চিত করেছে।","The server confirmed this preference was saved.");s.issue=="already"->t("সার্ভারে একই মান আছে; নতুন করে পাঠানো হয়নি।","The same value is already present; nothing new was sent.");s.issue=="seen"->t("পড়ে একই মান পাওয়া গেছে; মূল লেখার স্বীকৃতি পাওয়া যায়নি।","A read found the same value; the original write was not acknowledged.");s.issue=="changed"->t("পর্যালোচনার পরে অ্যাকাউন্টের মান বদলেছে। আবার দেখুন।","The account value changed after review. Review it again.");s.issue!=null->t("অ্যাকাউন্টের ফল নিশ্চিত নয়। ডিভাইসের পছন্দ বদলায়নি।","The account result could not be confirmed. Your device setting was not changed.");else->null};message?.let{Text(it,Modifier.testTag("appearance-account-result"))}}
    "sync-review"->{ProfileCard{ProfileFact(t("আগের অ্যাকাউন্ট মান","Reviewed account value"),remoteReview?.let{appearanceName(it.value)}?:t("অজানা","Unknown"));ProfileFact(t("নতুন অ্যাকাউন্ট মান","New account value"),appearanceName(current))};Text(t("শুধু এই এক সেটিংসের মান প্রতিস্থাপন হবে। অন্য ডিভাইসে এখনই পরিবর্তনের নিশ্চয়তা নেই।","This replaces only this one account setting. Other devices are not guaranteed to change immediately."))}
    "review"->{Text(if(language)t("ভাষা পরিবর্তনের পর্যালোচনা","Review language change")else t("থিম পরিবর্তনের পর্যালোচনা","Review theme change"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
      ProfileCard{ProfileFact(t("নির্বাচিত","Selected"),appearanceName(draft));ProfileFact(t("অন্য পেজ","Other pages"),t("এই ডিভাইসের অ্যাপ","The app on this device"));ProfileFact(t("ফল","Result"),t("নিশ্চিত করলে ডিভাইসে সংরক্ষণ","Save on this device after confirmation"))}
      if(language)Text(t("সরবরাহকারীর পণ্যের নাম, আসল SKU বা চুক্তির ভাষা অনুবাদ করা হবে না।","Supplier product names, original SKUs and filed contract text are not translated."))}
    "dark","light"->{Text(if(panel=="dark")t("গাঢ় থিম প্রিভিউ","Dark theme preview")else t("আলোর থিম প্রিভিউ","Light theme preview"),fontWeight=FontWeight.Bold)
      val c=zylodPreviewScheme(panel=="dark");Surface(color=c.background,contentColor=c.onBackground,shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,c.outlineVariant),modifier=Modifier.fillMaxWidth().testTag("appearance-preview-detail")){
       Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){ProfileFact(t("ব্যাকগ্রাউন্ড","Background"),appearanceName(panel));ProfileFact(t("প্রধান","Primary"),if(panel=="dark")t("গাঢ় লাল","Deep red")else t("লাল","Red"));Surface(color=c.primary,contentColor=c.onPrimary,shape=RoundedCornerShape(8.dp)){Text(t("নমুনা লেখা","Sample label"),Modifier.padding(8.dp))}}}
      Text(t("প্রিভিউ দেখলে সক্রিয় থিম বদলায় না।","Previewing does not change the active theme."))}
    else->{Text(if(panel=="choose")t("ভাষা নির্বাচন","Choose language")else if(language)t("অ্যাপের ভাষা বাছাই করুন","Choose app language")else t("অ্যাপের রঙের ধরন বাছাই করুন","Choose the app theme"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
      if(!language)Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(9.dp)){
        for(v in listOf("light","dark"))ThemeMini(v,Modifier.weight(1f)){panel=v}
      }
      val opts=if(language)kind.choices else listOf("system","light","dark")
      for(v in opts){val checked=draft==v;Surface(onClick={draft=v;localReceipt=null;if(language&&panel=="main")panel="choose"},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("appearance-option-"+v),shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,if(checked)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),color=MaterialTheme.colorScheme.surface){
        Row(Modifier.padding(horizontal=12.dp,vertical=8.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){RadioButton(checked,null);Column{Text(appearanceName(v),fontWeight=FontWeight.SemiBold);if(language&&panel=="main")Text(if(v=="bn")t("ডিফল্ট","Default")else t("ঐচ্ছিক","Optional"),style=MaterialTheme.typography.bodySmall)}}}}
      if(panel=="choose"){ProfileCard{ProfileFact(t("বর্তমান","Current"),appearanceName(current))};val sample=ZylodLanguage.from(draft);ProfileCard{ProfileFact(t("প্রিভিউ","Preview"),sample.choose("অর্ডার","Orders")+" · "+sample.digits("12.50"))}}
      localReceipt?.takeIf{it==current}?.let{Text(t("এই ডিভাইসে সংরক্ষিত: ","Saved on this device: ")+appearanceName(it),Modifier.testTag("appearance-saved"))}
    }
   }
 }
}
@Composable private fun ThemeMini(v:String,m:Modifier,go:()->Unit){
 val c=zylodPreviewScheme(v=="dark");Surface(onClick=go,modifier=m.testTag("appearance-preview-"+v),shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,c.outlineVariant),color=c.background,contentColor=c.onBackground){
  Column(Modifier.padding(10.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){Text(appearanceName(v),fontWeight=FontWeight.Bold);Spacer(Modifier.fillMaxWidth().height(9.dp).background(c.primaryContainer,RoundedCornerShape(4.dp)));Spacer(Modifier.fillMaxWidth().height(22.dp).background(c.surfaceVariant,RoundedCornerShape(4.dp)));Row(horizontalArrangement=Arrangement.spacedBy(5.dp)){repeat(2){Spacer(Modifier.weight(1f).height(26.dp).background(c.secondary,RoundedCornerShape(4.dp)))}}}
 }
}
