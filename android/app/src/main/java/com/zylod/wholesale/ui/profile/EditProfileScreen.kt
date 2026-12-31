package com.zylod.wholesale.ui.profile
import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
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
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.auth.maskRegistrationContact
import com.zylod.wholesale.ui.theme.LocalZylodLanguage

@Composable private fun identityLabel(k:String):String{val t=LocalZylodLanguage.current::choose;return when(k){
 "fullName"->t("পূর্ণ নাম","Full name");"businessName"->t("ব্যবসার নাম","Business name");"businessType"->t("ব্যবসার ধরন","Business type");"companyName"->t("প্রতিষ্ঠানের নাম","Company name");else->t("অজানা ক্ষেত্র","Unknown field")
}}
@Composable private fun identityValue(k:String,v:String?):String{val t=LocalZylodLanguage.current::choose
 if(v.isNullOrBlank())return t("নথিভুক্ত নেই","Not recorded");if(k!="businessType")return v
 return when(v){"individual"->t("ব্যক্তিগত","Individual");"retailer"->t("খুচরা বিক্রেতা","Retailer");"distributor"->t("পরিবেশক","Distributor");"wholesaler"->t("পাইকার","Wholesaler");"manufacturer"->t("প্রস্তুতকারক","Manufacturer");else->t("অন্যান্য নথিভুক্ত ধরন","Other recorded type")}
}
@Composable fun EditProfileScreen(focus:EditProfileFocus,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val lang=LocalZylodLanguage.current;val t=lang::choose;val business=focus==EditProfileFocus.BUSINESS
 val vm:EditProfileViewModel=viewModel(key="reviewed-profile-089-099:"+focus.name){EditProfileViewModel(ctx,focus)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val secure=ZylodApp.instance.securePrefs
  val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="native_base_url"||k=="auth_token")vm.load()}
  cfg.registerOnSharedPreferenceChangeListener(listener);secure.registerOnSharedPreferenceChangeListener(listener);vm.load()
  onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);secure.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val p=s.profile?.takeIf{vm.active()};val f=s.fields?.takeIf{p!=null&&p.id==it.ownerId}
 var panel by rememberSaveable(p?.id,focus){mutableStateOf("home")};var leave by remember(p?.id){mutableStateOf(false)}
 val edited=f!=null&&s.draft!=f.draft(focus)
 fun back(){when{leave->leave=false;s.busy->Unit;s.review!=null&&!s.pending->vm.backFromReview();panel!="home"->panel="home";edited&&!s.pending->leave=true;else->onBack?.invoke()}}
 BackHandler(leave||s.busy||panel!="home"||s.review!=null||edited){back()}
 val heading=when{leave->t("খসড়া ছেড়ে যাবেন?","Leave draft?");s.pending->t("মূল জমার রসিদ","Original filing");s.review!=null||s.conflict.isNotEmpty()->t("পরিবর্তন পর্যালোচনা","Review changes");panel=="detail"->if(business)t("ব্যবসার পরিচিতি","Business identity")else t("যোগাযোগের তথ্য","Contact details");panel=="docs"->t("ব্যবসার নথি","Business documents");business->t("ব্যবসার প্রোফাইল","Business profile");else->t("প্রোফাইল সম্পাদনা","Edit profile")}
 val label=when{leave->t("খসড়া ছেড়ে যান","Discard draft");s.guest->t("লগইন","Sign in");s.busy->t("অপেক্ষা করুন","Please wait");panel=="abandon"->t("নতুন পর্যালোচনা","Start fresh review");s.pending->t("মূল রসিদ যাচাই","Check original receipt");s.conflict.isNotEmpty()->if(s.error=="conflictReviewed")t("বর্তমান মান বুঝেছি","Use reviewed current values")else t("বর্তমান মান পড়ুন","Read current values");s.review!=null->t("নিশ্চিত করে সংরক্ষণ","Confirm save");s.receipt!=null->t("বর্তমান তথ্য দেখুন","View current data");p==null||f==null->t("আবার পড়ুন","Read again");panel=="docs"->t("ফিরে যান","Back");panel=="detail"->t("পরিবর্তন পর্যালোচনা","Review changes");else->if(business)t("ব্যবসার তথ্য সম্পাদনা","Edit business details")else t("তথ্য সম্পাদনা","Edit details")}
 AuthReferenceFrame(heading,{back()},label,{
   when{leave->{leave=false;onBack?.invoke()};s.guest->openPage("login","");panel=="abandon"->{panel="home";vm.abandonMissing()};s.pending->vm.recover()
    s.conflict.isNotEmpty()->if(s.error=="conflictReviewed"){vm.acknowledgeCurrent();panel="detail"}else vm.readConflict()
    s.review!=null->vm.submit();s.receipt!=null->{panel="home";vm.load()};p==null||f==null->vm.load();panel=="docs"->panel="home";panel=="detail"->vm.review();else->panel="detail"}
 },enabled=!s.busy&&(panel!="detail"||s.review!=null||s.pending||s.conflict.isNotEmpty()||s.receipt!=null||edited)){
   if(s.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
   when{
    leave->{Text(t("পরিবর্তনগুলো এখনও সংরক্ষিত নয়।","These changes have not been saved."));AccountRow(t("সম্পাদনায় থাকুন","Keep editing"),null,"ArrowLeft","identity-stay"){leave=false}}
    s.guest->Text(t("নিজের তথ্য দেখতে লগইন করুন।","Sign in to view your details."),Modifier.testTag("identity-guest"))
    panel=="abandon"->Text(t("শেষবার পড়ে মূল রসিদ পাওয়া যায়নি। এটি বাতিল হওয়ার প্রমাণ নয়। পুরনো কী ছেড়ে বর্তমান তথ্য নতুন করে পর্যালোচনা করবেন?","No receipt was found at the last read. That is not evidence of cancellation. Leave the old key and review current data again?"))
    s.pending->{Text(if(s.error=="notYet")t("মূল জমার রসিদ এখনও পাওয়া যায়নি।","No original receipt has been recorded yet.")else t("ফল অনিশ্চিত। নতুন করে সংরক্ষণ না করে মূল রসিদ পড়ুন।","The outcome is uncertain. Check the original receipt without saving again."),Modifier.testTag("identity-pending"))
      if(s.error=="notYet")AccountRow(t("পুরনো কী ছেড়ে নতুন পর্যালোচনা","Leave old key and review again"),null,"RefreshCw","identity-abandon"){panel="abandon"}}
    s.conflict.isNotEmpty()->{Text(t("অন্য জায়গায় পর্যালোচিত তথ্য বদলেছে। আপনার খসড়া রাখা আছে।","A reviewed value changed elsewhere. Your draft was kept."),Modifier.testTag("identity-conflict"))
      s.conflict.forEach{(key,change)->ProfileCard{Text(identityLabel(key),fontWeight=FontWeight.Bold);ProfileFact(t("আগে দেখা","Previously reviewed"),identityValue(key,change.expected));if(s.error=="conflictReviewed")ProfileFact(t("সার্ভারে এখন","Current on server"),identityValue(key,f?.values?.get(key)));ProfileFact(t("আপনার খসড়া","Your draft"),identityValue(key,change.value))}}}
    s.review!=null->{val v=s.review!!;Text(t("শুধু পরিবর্তিত ক্ষেত্র","Only changed fields"),Modifier.testTag("identity-review"),fontWeight=FontWeight.Bold);v.changes.forEach{(k,c)->ProfileCard{Text(identityLabel(k),fontWeight=FontWeight.Bold);ProfileFact(t("পূর্বের মান","Reviewed value"),identityValue(k,c.expected));ProfileFact(t("নতুন মান","New value"),identityValue(k,c.value))}}
      if(v.acceptSupplierVerificationReview)Text(t("প্রতিষ্ঠানের নাম বদলালে সংশ্লিষ্ট সরবরাহকারী যাচাই ও নথি আবার পর্যালোচনায় যেতে পারে।","Changing the company name may return supplier verification and affected documents to review."))
      AccountRow(t("খসড়া সম্পাদনা","Edit draft"),null,"Pencil","identity-edit-again"){vm.backFromReview()}}
    s.receipt!=null->{val original=s.receipt!!;Text(t("মূল পরিবর্তন নথিভুক্ত","Original change recorded"),Modifier.testTag("identity-receipt"),fontWeight=FontWeight.Bold)
      original.changes.forEach{(k,c)->ProfileFact(identityLabel(k),identityValue(k,c.value))}
      if(original.role=="supplier")ProfileFact(t("জমার পর যাচাইয়ের অবস্থা","Review status at filing"),supplierReviewLabel(original.verificationAfter))
      if(f==null||original.changes.any{(k,c)->f.values[k]!=c.value})Text(t("এটি মূল জমার রসিদ; বর্তমান তথ্য আলাদা হতে পারে।","This is the original receipt; current values may differ."))}
    p==null->{if(!s.busy)Text(t("বর্তমান প্রোফাইল পড়া যায়নি।","The current profile could not be read."))}
    panel=="docs"->{Text(t("সীমিত নথি","Restricted documents"),fontWeight=FontWeight.Bold);Text(t("ব্যক্তিগত কর বা লাইসেন্সের নথি এই প্রকাশ্য পরিচিতি ফর্মে সংযুক্ত বা প্রকাশ করা হয় না।","Private tax or trade-license documents are never published or attached to this identity form."))
      if(p.userType=="supplier")AccountRow(t("নিজের যাচাইয়ের অবস্থা","Your verification status"),t("প্রযোজ্য নথির অনুমোদিত ধাপ","Authorized document workflow"),"Shield","identity-docs-status"){openPage("supplier-verification-status","")}
      AccountRow(t("করসংক্রান্ত তথ্য","Tax information"),null,"FileText","identity-tax"){openPage("tax-information","")}}
    panel=="detail"&&f!=null->{if(s.error=="validation")Text(t("একটি সঠিক পরিবর্তিত মান দিন এবং প্রযোজ্য যাচাইয়ের শর্ত স্বীকার করুন।","Enter a valid changed value and acknowledge any required verification review."),color=MaterialTheme.colorScheme.error)
      f.editable(focus).forEach{k->if(k=="businessType"){Text(identityLabel(k),fontWeight=FontWeight.Bold);f.businessTypeChoices.forEach{option->FilterChip(s.draft[k]==option,{vm.edit(k,option)},{Text(identityValue(k,option))},modifier=Modifier.heightIn(min=48.dp).testTag("identity-type-"+option))}}
        else OutlinedTextField(value=s.draft[k].orEmpty(),onValueChange={vm.edit(k,it)},label={Text(identityLabel(k))},modifier=Modifier.fillMaxWidth().testTag("identity-"+k),singleLine=true,enabled=!s.busy)}
      if(f.companyChangeRequiresReview){Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Checkbox(s.supplierAck,vm::acknowledge,modifier=Modifier.testTag("identity-kyc-ack"));Text(t("নাম পরিবর্তনে সংশ্লিষ্ট যাচাই আবার পর্যালোচনায় যেতে পারে বুঝেছি।","I understand this company name change may reopen the applicable verification review."))}}
      if(!business)ContactFacts(p,openPage)else AccountRow(t("সংরক্ষিত ডেলিভারি ঠিকানা","Saved delivery addresses"),t("ব্যবসার নিবন্ধিত ঠিকানা হিসেবে ধরা হবে না।","Not treated as your registered business address."),"MapPin","identity-address"){openPage("address-book","")}
    }
    else->{ProfileCard{Text(if(business)t("ব্যবসার পরিচিতি","Business identity")else t("ব্যক্তিগত তথ্য","Personal details"),fontWeight=FontWeight.Bold);if(f!=null)f.editable(focus).forEach{k->ProfileFact(identityLabel(k),identityValue(k,f.values[k]))}else Text(t("এই ভূমিকায় সম্পাদনাযোগ্য পরিচিতি নিশ্চিত হয়নি।","No editable identity record was confirmed for this role."));ProfileFact(t("ভূমিকা","Role"),roleLabel(p.userType))}
     if(f!=null)AccountRow(if(business)t("ব্যবসার পরিচিতি সম্পাদনা","Edit business identity")else t("যোগাযোগের তথ্য","Contact details"),null,"Pencil","identity-details"){panel="detail"}
     if(business)AccountRow(t("ব্যবসার নথি","Business documents"),null,"FileText","identity-documents"){panel="docs"}else{ContactFacts(p,openPage);AccountRoute("profile-photo",openPage)}
    }
   }
 }
}
@Composable private fun ContactFacts(p:OwnerProfile,openPage:(String,String)->Unit){
 val lang=LocalZylodLanguage.current;val t=lang::choose;ProfileCard{
  Text(t("অ্যাকাউন্টের যোগাযোগ","Account contact"),fontWeight=FontWeight.Bold)
  for((kind,value) in listOf("phone" to p.phone,"email" to p.email)){
   val isPhone=kind=="phone";val n=if(isPhone)t("মোবাইল","Phone")else t("ইমেইল","Email");val verified=if(isPhone)p.phoneVerified() else p.emailVerified()
   ProfileFact(n,value?.takeIf(String::isNotBlank)?.let{maskRegistrationContact(it,lang.code!="en")}?:t("দেওয়া নেই","Not provided"))
   if(!value.isNullOrBlank())AccountRow(verifiedLabel(value,verified),n,"Shield","identity-verify-"+kind){openPage(if(isPhone)"phone-verification" else "email-verification","")}
  }
  Text(t("এখানে ফোন বা ইমেইল বদলানো যায় না। যাচাই শুধু বর্তমানে নথিভুক্ত যোগাযোগের জন্য।","Phone and email cannot be replaced here. Verification is for the current recorded contact only."),style=MaterialTheme.typography.bodySmall)
 }
}
