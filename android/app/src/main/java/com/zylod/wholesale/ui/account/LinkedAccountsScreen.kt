package com.zylod.wholesale.ui.account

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
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*

private fun providerName(p:String)=when(p){"google"->"Google";"facebook"->"Facebook";"instagram"->"Instagram";"whatsapp"->"WhatsApp";else->p}
@Composable fun LinkedAccountsScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:ContactReferencesViewModel=viewModel(key="owner-contacts-096"){ContactReferencesViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val sec=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val o=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
  sec.registerOnSharedPreferenceChangeListener(o);cfg.registerOnSharedPreferenceChangeListener(o);vm.load();onDispose{sec.unregisterOnSharedPreferenceChangeListener(o);cfg.unregisterOnSharedPreferenceChangeListener(o)}}
 val p=s.owner?.takeIf{vm.active()};val v=s.refs?.takeIf{p!=null&&it.ownerId==p.id};val pending=s.pending?.takeIf{p!=null&&it.ownerId==p.id};val ack=s.original?.takeIf{p!=null&&it.ownerId==p.id}
 var panel by rememberSaveable(p?.id){mutableStateOf("root")};var provider by rememberSaveable(p?.id){mutableStateOf("google")};var rowId by rememberSaveable(p?.id){mutableStateOf("")}
 // Raw contact draft intentionally not persisted to the activity bundle, logs or the local receipt.
 var value by remember(p?.id){mutableStateOf("")};var basis by remember(p?.id){mutableStateOf<ContactBasis?>(null)}
 val row=v?.selected(rowId);fun back(){when(panel){"disconnect"->panel="provider";"review-add"->panel="add";"review-remove","add"->panel="refs";"refs"->panel="root";"root"->onBack?.invoke();else->panel="root"}}
 BackHandler(enabled=panel!="root"&&pending==null){back()}
 val a=when{s.busy->t("পড়া হচ্ছে","Loading");s.guest->t("প্রবেশ করুন","Sign in");p==null->t("আবার পড়ুন","Try again");ack!=null->t("বর্তমান তালিকা দেখুন","View current list");pending!=null->t("মূল রসিদ পড়ুন","Read original receipt");panel=="root"->t("সেটিংসে ফিরুন","Back to settings");panel=="refs"&&v==null->t("তালিকা আবার পড়ুন","Retry reading list");panel=="add"->t("পর্যালোচনা করুন","Review");panel=="review-add"->t("যোগাযোগের তথ্য সংরক্ষণ","Save contact reference");panel=="review-remove"->t("শুধু এই তথ্য মুছুন","Remove only this reference");panel=="disconnect"->t("পর্যালোচনা শেষ","Finish review");else->t("ফিরে যান","Back")}
 AuthReferenceFrame(t("সংযুক্ত অ্যাকাউন্ট","Linked accounts"),{back()},a,{
  when{s.guest->openPage("login","");p==null->vm.load();ack!=null->{value="";vm.done();panel="refs"};pending!=null->vm.recover();panel=="root"->{if(onBack!=null)onBack()else openPage("account-settings","")};panel=="refs"&&v==null->vm.load();panel=="add"->{basis=v?.basis;panel="review-add"};panel=="review-add"->{val b=basis;if(v==null||b==null||v.basis!=b){panel="add"}else vm.add(b,provider,value)};panel=="review-remove"->{val b=basis;if(b==null||v==null||v.basis!=b||row==null)panel="refs" else vm.remove(b,rowId)};else->back()}
 },enabled=!s.busy&&(pending!=null||p==null||when(panel){"add","review-add"->v?.canAdd(provider,value.trim())==true||panel=="review-add"&&basis!=v?.basis;"review-remove"->row!=null||basis!=v?.basis;else->true}),busy=s.busy,onMore=if(p!=null&&panel=="root"&&pending==null)({panel="refs"})else null){
 when{
  s.busy->Text(t("নিজের অ্যাকাউন্ট পড়া হচ্ছে…","Reading your account…"))
  s.guest->Text(t("নিজের যোগাযোগ ও অ্যাকাউন্ট সুরক্ষা দেখতে প্রবেশ করুন।","Sign in to see your contacts and account security."))
  p==null->Text(t("এই অ্যাকাউন্টের তথ্য পড়া যায়নি।","Could not read this account."))
  ack!=null->{LaunchedEffect(ack.id){value=""};Text(t("মূল পরিবর্তনের রসিদ","Original change receipt"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("handle-original"));ProfileCard{ProfileFact(t("পরিষেবা","Service"),providerName(ack.provider));ProfileFact(t("যোগাযোগের তথ্য","Contact reference"),if(ack.action=="add")t("সংরক্ষিত হয়েছিল","Was saved")else t("মোছা হয়েছিল","Was removed"));Text(ack.id)}
   Text(t("এটি লগইন সংযোগ বা বিচ্ছিন্ন করার রসিদ নয়।","This is not proof of linking or disconnecting a sign-in provider."));if(v!=null)Text(if(v.accounts.any{it.id==ack.entryId})t("তথ্যটি এখন তালিকায় আছে।","The reference is currently listed.")else t("তথ্যটি এখন তালিকায় নেই।","The reference is not currently listed."))else Text(t("বর্তমান তালিকা পড়া যায়নি।","The current list could not be read."))}
  pending!=null->{Text(t("ফল নিশ্চিত নয়। মূল কী দিয়ে রসিদ পড়ুন।","The outcome is uncertain. Read the original receipt."));if(s.missing){if(pending.action=="add")OutlinedTextField(value,{value=it},singleLine=true,label={Text(t("একই যোগাযোগের তথ্য","Exact original contact"))},modifier=Modifier.fillMaxWidth());OutlinedButton(onClick={vm.retry(value)},enabled=pending.body(value.trim())!=null){Text(t("একই পর্যালোচিত পরিবর্তন আবার পাঠান","Retry this identical reviewed change"))}}}
  panel=="root"->{Text(t("অ্যাকাউন্ট সংযোগ পরিচালনা","Manage account connections"),fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleLarge)
   fun state(record:String?,verified:Boolean)=when{record.isNullOrBlank()->t("তথ্য নেই","Not recorded");verified->t("যাচাইকৃত","Verified");else->t("যাচাই করুন","Verify")}
   AccountRow(t("মোবাইল নম্বর","Mobile number"),state(p.phone,p.phoneVerified()),"Smartphone","linked-phone"){openPage("phone-verification","")}
   AccountRow(t("ইমেইল","Email"),state(p.email,p.emailVerified()),"Mail","linked-email"){openPage("email-verification","")}
   AccountRow(t("গুগল অ্যাকাউন্ট","Google account"),t("যাচাইকৃত সংযোগের তথ্য নেই","No verified connection on record"),"CircleDot","linked-google"){panel="provider"}
   AccountRow(t("অ্যাকাউন্ট সুরক্ষা","Account security"),null,"Shield","linked-security"){openPage("two-factor-auth","")}}
  panel=="provider"->{Text(t("সংযোগের বিস্তারিত","Connection details"),fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleLarge,modifier=Modifier.testTag("linked-detail"));ProfileCard{
   ProfileFact(t("প্রদানকারী","Provider"),"Google");ProfileFact(t("অবস্থা","Status"),t("যাচাইকৃত পরিচয়ের প্রমাণ নেই","No verified provider identity"));ProfileFact(t("মাস্ক","Account mask"),t("প্রদানকারীর অ্যাকাউন্ট জানা নেই","Provider account not known"));ProfileFact(t("নিরাপত্তা","Security"),t("পরিবর্তনে পুনঃযাচাই দরকার","Reauthentication required for changes"))}
   AccountRow(t("বিচ্ছিন্ন করার শর্ত","Requirements to disconnect"),null,"Shield","linked-disconnect"){panel="disconnect"};AccountRow(t("নিজের সংরক্ষিত যোগাযোগ","Saved contact references"),null,"FileText","linked-refs"){panel="refs"}}
  panel=="disconnect"->{Text(t("অ্যাকাউন্ট বিচ্ছিন্ন করুন","Disconnect account"),fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleLarge,modifier=Modifier.testTag("linked-gate"));ProfileCard{
   ProfileFact(t("প্রদানকারী","Provider"),"Google");ProfileFact(t("বিকল্প লগইন","Alternate sign-in"),t("নিশ্চিত নয়","Not proven"));ProfileFact(t("ফল","Result"),t("বিচ্ছিন্ন করা যাবে না","Disconnect unavailable"))}
   Text(t("যাচাইকৃত সংযোগ, অন্য কার্যকর লগইন ও সাম্প্রতিক পুনঃযাচাই ছাড়া বিচ্ছিন্ন করা হবে না। সংরক্ষিত নাম বা যোগাযোগ মোছা আলাদা কাজ।","Disconnect requires a confirmed provider identity, a working alternative sign-in and recent reauthentication. Removing a saved handle is a separate action."))}
  panel=="refs"->{Text(t("নিজের সংরক্ষিত যোগাযোগ","Saved contact references"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("handle-roster"));Text(t("নিজের দেওয়া তথ্য। কোনো লগইন তৈরি বা প্রকাশ করে না।","Self-declared only. Saving a handle does not create a sign-in or publish it."));if(v==null)Text(t("তালিকা পড়া যায়নি। কোনো তথ্য বদলানো যাবে না।","Could not read the list. Changes are unavailable."))
   else {if(!v.storageReadable||v.unreadableEntryCount>0)Text(t("কিছু সংরক্ষিত তথ্য পড়া যায়নি। অচেনা রেকর্ড মুছবেন না।","Some stored entries cannot be read. Unknown entries will not be removed."));if(v.accounts.isEmpty()&&v.storageReadable&&v.unreadableEntryCount==0)Text(t("কোনো যোগাযোগ সংরক্ষিত নেই।","No saved contact references."));for((i,r)in v.accounts.withIndex()){ProfileCard{ProfileFact(providerName(r.provider),maskedContact(r.handle)?:t("তথ্য নেই","Unknown"));if(r.removable&&r.id!=null&&v.storageReadable)TextButton(onClick={basis=v.basis;rowId=r.id;panel="review-remove"},modifier=Modifier.testTag("handle-remove-"+i)){Text(t("এই তথ্য সরান","Remove this reference"))}else Text(t("আগের রেকর্ড আলাদা করে শনাক্ত করা যায়নি।","Historical record cannot be uniquely selected."))}}
   if(v.remainingCapacity>0&&v.storageReadable)AccountRow(t("যোগাযোগ যোগ করুন","Add contact reference"),null,"Plus","handle-add"){value="";panel="add"}else Text(t("নতুন তথ্য যোগ করার সুযোগ নেই।","No capacity for a new reference."))}}
  panel=="add"->{Text(t("যোগাযোগের তথ্য যোগ করুন","Add a contact reference"),fontWeight=FontWeight.Bold);for(pr in contactProviders)FilterChip(selected=pr==provider,onClick={provider=pr},label={Text(providerName(pr))},modifier=Modifier.heightIn(min=48.dp).testTag("handle-provider-"+pr))
   OutlinedTextField(value,{value=it.take(100)},singleLine=true,label={Text(t("নাম, ঠিকানা বা নম্বর","Handle, address or number"))},modifier=Modifier.fillMaxWidth().testTag("handle-value"))
   if(v!=null&&v.accounts.any{it.provider==provider&&it.handle==value.trim()})Text(t("একই তথ্য তালিকায় আছে।","This exact reference is already listed."))}
  else->{val del=panel=="review-remove";Text(if(del)t("যোগাযোগ মোছার পর্যালোচনা","Review removing a reference")else t("যোগাযোগ সংরক্ষণের পর্যালোচনা","Review saving a reference"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("handle-review"));ProfileCard{ProfileFact(t("পরিষেবা","Service"),providerName(if(del)row?.provider.orEmpty()else provider));ProfileFact(t("যোগাযোগ","Contact"),maskedContact(if(del)row?.handle else value)?:t("তথ্য নেই","Unknown"))}
   Text(t("শুধু নিজের যোগাযোগ তালিকা বদলাবে। লগইন, সংযোগ ও প্রকাশের অনুমতি বদলাবে না।","Only your saved contact list changes. No sign-in, provider connection, or publication permission changes."));if(basis!=v?.basis)Text(t("তালিকা বদলেছে। নতুন করে দেখুন।","The list changed. Review it again."))}
 }
 if(s.issue=="changed"){Text(t("সার্ভার পরিবর্তন নেয়নি। বর্তমান তালিকা আবার দেখে বাছুন।","The server refused the change. Review the current list."));TextButton(onClick={panel="refs"}){Text(t("তালিকা দেখুন","View list"))}}
 if(s.issue=="storage")Text(t("মূল রসিদের কী রাখা যায়নি। পরিবর্তন পাঠানো হয়নি।","Could not retain the original receipt key. The change was not submitted."))
 }
}
