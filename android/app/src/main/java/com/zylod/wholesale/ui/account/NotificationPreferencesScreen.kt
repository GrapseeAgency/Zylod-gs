package com.zylod.wholesale.ui.account

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.provider.Settings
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
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import kotlinx.serialization.json.*

private val noticeLabels=mapOf(
 "pushOrderUpdates" to ("অর্ডারের আপডেট" to "Order updates"),"pushDelivery" to ("ডেলিভারির খবর" to "Delivery updates"),"pushPriceDrops" to ("পণ্যের মূল্য কমলে" to "Price drops"),"pushPromotions" to ("অফার ও প্রচার" to "Offers and promotions"),
 "emailOrderUpdates" to ("অর্ডারের ইমেইল আপডেট" to "Order email updates"),"emailPromotions" to ("প্রচারের ইমেইল" to "Promotional email"),"inAppPromotions" to ("অ্যাপের ইনবক্সে প্রচার" to "Offers in the app inbox"),
 "emailDelivery" to ("ডেলিভারির ইমেইল" to "Delivery email"),"emailPriceDrops" to ("দাম কমার ইমেইল" to "Price-drop email"),"emailBackInStock" to ("পণ্য ফেরার ইমেইল" to "Back-in-stock email"),"pushBackInStock" to ("পণ্য আবার পাওয়া গেলে" to "Back-in-stock alerts"),"pushSystem" to ("সিস্টেমের খবর" to "System alerts"),"pushChat" to ("চ্যাটের খবর" to "Chat alerts"),"mentionNotify" to ("মেনশনের খবর" to "Mention alerts"),"digestEnabled" to ("সংকলিত খবর" to "Digest preference"),"quietHours" to ("নীরব সময়" to "Quiet hours"),"notificationSound" to ("শব্দ" to "Sound"))
private fun noticeLabel(k:String,l:ZylodLanguage)=noticeLabels[k]?.let{l.choose(it.first,it.second)}?:k
private fun pickSource(source:String,l:ZylodLanguage)=when(source){"platform_default"->l.choose("প্ল্যাটফর্মের প্রাথমিক পছন্দ","Platform default");"owner_reviewed"->l.choose("আপনার সংরক্ষিত পছন্দ","Your saved choice");else->l.choose("আগের রেকর্ড; কে বেছে নিয়েছেন জানা নেই","Earlier record; chooser unknown")}
private fun soundName(v:String,l:ZylodLanguage)=when(v){"default"->l.choose("ডিফল্ট","Default");"chime"->l.choose("ঘণ্টাধ্বনি","Chime");"silent"->l.choose("নিঃশব্দ","Silent");"vibrate"->l.choose("কম্পন","Vibrate");else->v}
private fun noticeDisplay(v:JsonElement,l:ZylodLanguage):String=when(v){
 is JsonObject->{val on=v["enabled"]==JsonPrimitive(true);val z=(v["timeZone"] as? JsonPrimitive)?.contentOrNull
  (if(on)l.choose("চালু","On")else l.choose("বন্ধ","Off"))+listOfNotNull((v["start"] as? JsonPrimitive)?.contentOrNull,(v["end"] as? JsonPrimitive)?.contentOrNull,z).joinToString(" · ",prefix=" ").let(l::digits)}
 is JsonPrimitive->if(v.isString)soundName(v.content,l)else if(v==JsonPrimitive(true))l.choose("চালু","On")else l.choose("বন্ধ","Off")
 else->l.choose("অনুপলব্ধ","Unavailable")
}
@Composable fun NotificationPreferencesScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,start:String="main"){
 val ctx=LocalContext.current;val app=ctx.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:NotificationPreferencesViewModel=viewModel(key="owner-notices-092"){NotificationPreferencesViewModel(app)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val sec=ZylodApp.instance.securePrefs;val cfg=app.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val obs=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load(true)}
  sec.registerOnSharedPreferenceChangeListener(obs);cfg.registerOnSharedPreferenceChangeListener(obs);vm.load();onDispose{sec.unregisterOnSharedPreferenceChangeListener(obs);cfg.unregisterOnSharedPreferenceChangeListener(obs)}}
 val lifecycle=LocalLifecycleOwner.current;var allowed by remember{mutableStateOf(false)};var sysError by remember{mutableStateOf(false)}
 DisposableEffect(lifecycle,ctx){fun read(){allowed=(ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).areNotificationsEnabled()};val o=LifecycleEventObserver{_,e->if(e==Lifecycle.Event.ON_RESUME)read()};read();lifecycle.lifecycle.addObserver(o);onDispose{lifecycle.lifecycle.removeObserver(o)}}
 val v=s.view;var panel by rememberSaveable(start,v?.ownerId){mutableStateOf(start)};var from by rememberSaveable(start,v?.ownerId){mutableStateOf(start)}
 fun back(){when{panel=="review"->{panel=from};panel!=start->panel=start;else->onBack?.invoke()}}
 BackHandler(enabled=panel!=start){back()}
 val qbase=v?.fields?.get("quietHours")?.value as? JsonObject;val q=(s.changes["quietHours"]?.value as? JsonObject)?:qbase
 val available=s.pending==null&&s.receipt==null&&!s.busy&&!s.stale&&v!=null
 val draft=if(v!=null)noticeCommand(v.ownerId,s.changes)else null
 val action=when{s.guest->t("প্রবেশ করুন","Sign in");s.busy->t("অপেক্ষা করুন","Please wait");s.receipt!=null->t("বর্তমান পছন্দ দেখুন","View current preferences");s.pending!=null->t("আগের রসিদ খুঁজুন","Check original receipt");v==null->t("আবার পড়ুন","Try again");s.stale->t("বর্তমান মান নিয়ে আবার পর্যালোচনা","Review against current values");panel=="more"||panel=="system"->t("ফিরে যান","Back");panel=="review"->t("নিশ্চিত করে সংরক্ষণ","Confirm and save");else->t("পর্যালোচনা করুন","Review changes")}
 AuthReferenceFrame(t("নোটিফিকেশন পছন্দ","Notification preferences"),{back()},action,{
  when{s.guest->openPage("login","");s.receipt!=null->{vm.done();panel=start};s.pending!=null->vm.recover();v==null->vm.load(true);s.stale->{vm.rebase();panel="review"};panel in setOf("more","system")->back();panel=="review"->vm.save();else->{from=panel;panel="review"}}
 },enabled=!s.busy&&(s.guest||s.receipt!=null||s.pending!=null||v==null||s.stale||panel in setOf("system","more")||draft!=null),busy=s.busy,onMore=if(available&&panel!="review")({panel="more"})else null){
  when{
   s.guest->Text(t("অ্যাকাউন্টের পছন্দ দেখতে নিজের সেশনে প্রবেশ করুন।","Sign in to see your account preferences."))
   s.busy->Text(t("সার্ভারের তথ্য পড়া হচ্ছে…","Checking the server…"))
   v==null->Text(t("পছন্দ এখন পড়া যায়নি। কোনো পরিবর্তন করা হয়নি।","Preferences could not be read. Nothing was changed."))
   s.receipt!=null->{val rec=s.receipt!!;Text(t("মূল পরিবর্তনের রসিদ","Original change receipt"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("notice-receipt"));Text(rec.id)
    rec.results.forEach{(k,field)->ProfileFact(noticeLabel(k,l),noticeDisplay(field.value,l))}
    Text(t("এটি ঐ সময়ের সংরক্ষণ। ডিভাইসে পাঠানো বা পাওয়ার প্রমাণ নয়।","This records the original save, not delivery to a device."));if(s.issue=="current_unknown")Text(t("বর্তমান অবস্থা পড়া যায়নি।","Current settings could not be read."))}
   s.pending!=null->{Text(t("আগের জমার ফল এখনো অনিশ্চিত। রসিদ দেখা নতুন পরিবর্তন করে না।","The previous save is uncertain. Checking the receipt makes no changes."))
    if(s.missing){Text(t("এখনো মূল রসিদ নেই। একই পছন্দ আবার নিশ্চিত করতে পারেন।","No original receipt is recorded yet. You may explicitly retry the same choices."));OutlinedButton(onClick={vm.save(true)}){Text(t("একই জমা আবার পাঠান","Retry identical filing"))}}}
   s.stale->{Text(t("অন্য জায়গায় পছন্দ বদলেছে। আপনার খসড়া সংরক্ষিত আছে।","Preferences changed elsewhere. Your draft is still here."));s.changes.forEach{(k,c)->ProfileCard{Text(noticeLabel(k,l));ProfileFact(t("আগে","Before"),noticeDisplay(c.expected.value,l));v.fields[k]?.let{ProfileFact(t("এখন","Now"),noticeDisplay(it.value,l))};ProfileFact(t("খসড়া","Draft"),noticeDisplay(c.value,l))}}}
   panel=="review"->{Text(t("শুধু এই পরিবর্তনগুলো সংরক্ষিত হবে","Only these changes will be saved"),fontWeight=FontWeight.Bold);s.changes.forEach{(k,c)->ProfileCard{Text(noticeLabel(k,l));ProfileFact(t("আগে","Before"),noticeDisplay(c.expected.value,l)+" · "+pickSource(c.expected.source,l));ProfileFact(t("নতুন","New"),noticeDisplay(c.value,l));if(k in promoKeys)Text(if(c.value==JsonPrimitive(true))t("শুধু এই মাধ্যমে প্রচারে সম্মতি","Opt in to promotions on this channel only")else t("শুধু এই মাধ্যমে প্রচার বন্ধ","Opt out on this channel only"));TextButton(onClick={vm.discard(k)}){Text(t("খসড়া থেকে বাদ দিন","Remove change"))}}}}
   panel=="system"->{Text(t("এই ডিভাইসের বিজ্ঞপ্তি","Notifications on this device"),fontWeight=FontWeight.Bold);ProfileFact(t("অ্যান্ড্রয়েডের অনুমতি","Android permission"),if(allowed)t("অনুমোদিত","Allowed")else t("অনুমোদিত নয়","Not allowed"));Text(t("অ্যাকাউন্টে পছন্দ সংরক্ষণে ডিভাইসের অনুমতি বদলায় না। অনুমতি থাকলেও বার্তা পৌঁছানোর নিশ্চয়তা নেই।","Saving account preferences does not change Android permission. Permission alone does not confirm delivery."));OutlinedButton(onClick={val intent=if(Build.VERSION.SDK_INT>=26)Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,ctx.packageName)else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+ctx.packageName));sysError=runCatching{ctx.startActivity(intent)}.isFailure}){Text(t("অ্যান্ড্রয়েড সেটিংস খুলুন","Open Android settings"))};if(sysError)Text(t("সেটিংস খোলা যায়নি।","Could not open Android settings."))}
   panel=="more"->{AccountRow(t("বিজ্ঞপ্তির ক্যাটাগরি","Notification categories"),null,"list","notice-categories"){panel="categories"};AccountRow(t("নীরব সময় ও শব্দ","Quiet hours and sound"),null,"schedule","notice-quiet"){panel="quiet"};AccountRow(t("ডিভাইসের অনুমতি","Device permission"),null,"settings","notice-system"){panel="system"}}
   panel=="quiet"&&q!=null->{Text(t("নীরব সময় ও শব্দ","Quiet hours and sound"),fontWeight=FontWeight.Bold)
    val on=q["enabled"]==JsonPrimitive(true);val st=(q["start"] as? JsonPrimitive)?.contentOrNull.orEmpty();val en=(q["end"] as? JsonPrimitive)?.contentOrNull.orEmpty();val zone=(q["timeZone"] as? JsonPrimitive)?.contentOrNull
    fun quiet(flag:Boolean,a:String?,b:String?,tz:String?){vm.change("quietHours",quietValue(flag,a,b,tz))}
    ProfileFact(t("বর্তমান উৎস","Current source"),pickSource(v.fields.getValue("quietHours").source,l));Row(verticalAlignment=Alignment.CenterVertically){Text(t("নীরব সময়","Quiet hours"),Modifier.weight(1f));Switch(on,{if(it)quiet(true,st,en,zone)else quiet(false,null,null,null)})}
    if(on){OutlinedTextField(st,{quiet(true,it,en,zone)},singleLine=true,label={Text(t("শুরু (২৩:০০)","Start (23:00)"))},modifier=Modifier.fillMaxWidth().testTag("notice-start"));OutlinedTextField(en,{quiet(true,st,it,zone)},singleLine=true,label={Text(t("শেষ (০৬:০০)","End (06:00)"))},modifier=Modifier.fillMaxWidth().testTag("notice-end"))
     OutlinedButton({quiet(true,st,en,"Asia/Dhaka")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(zone=="Asia/Dhaka")t("✓ বাংলাদেশ · Asia/Dhaka","✓ Bangladesh · Asia/Dhaka")else t("সময় অঞ্চল বাছুন: বাংলাদেশ","Select time zone: Bangladesh"))}
     if(s.changes.containsKey("quietHours")&&noticeCommand(v.ownerId,mapOf("quietHours" to s.changes.getValue("quietHours")))==null)Text(t("পৃথক শুরুর ও শেষের সময় HH:mm আকারে দিন এবং সময় অঞ্চল বাছুন।","Enter distinct start and end times in HH:mm and select the time zone."))}
    Text(t("শব্দের পছন্দ","Sound preference"),fontWeight=FontWeight.Bold);val x=s.changes["notificationSound"]?.value?:v.fields.getValue("notificationSound").value
    for(choice in v.soundChoices){val selected=x==JsonPrimitive(choice);Surface(onClick={vm.change("notificationSound",JsonPrimitive(choice))},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("notice-sound-"+choice),shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,if(selected)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){Row(Modifier.padding(8.dp),verticalAlignment=Alignment.CenterVertically){RadioButton(selected,null);Text(soundName(choice,l))}}}
    Text(t("এগুলো অ্যাকাউন্টের পছন্দ; প্লেব্যাক বা নীরব সময় কার্যকর হওয়ার প্রমাণ নয়।","These are saved preferences, not proof of playback or scheduled quiet delivery."))}
   else->{val fields=if(panel=="categories")noticeBooleanKeys else listOf("pushOrderUpdates","pushDelivery","pushPriceDrops","pushPromotions","emailOrderUpdates");Text(if(panel=="categories")t("বিজ্ঞপ্তির ক্যাটাগরি","Notification categories")else t("কোন খবর পেতে চান বাছুন","Choose which updates you want"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    for(k in fields){val f=v.fields.getValue(k);val edited=s.changes[k];val on=(edited?.value?:f.value)==JsonPrimitive(true);val channel=when{ k.startsWith("push")->t("পুশ","Push");k.startsWith("email")->t("ইমেইল","Email");k=="inAppPromotions"->t("ইনবক্স","Inbox");else->null}
     Surface(onClick={vm.change(k,JsonPrimitive(!on))},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("notice-"+k),shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,if(edited!=null)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
      Row(Modifier.padding(horizontal=12.dp,vertical=8.dp),verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text(noticeLabel(k,l),fontWeight=FontWeight.SemiBold);Text(listOfNotNull(channel,if(edited!=null)t("খসড়া","Draft")else pickSource(f.source,l)).joinToString(" · "),style=MaterialTheme.typography.bodySmall)};Switch(on,null)}}
    }
    if(s.issue=="invalid"||s.issue=="storage")Text(t("সংরক্ষণ হয়নি। খসড়া পর্যালোচনা করুন।","Not saved. Check the draft."))
   }
  }
 }
}
