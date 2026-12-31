package com.zylod.wholesale.ui.paychoice

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.home.homeNumber
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.ZylodLanguage

private val bg=Color(0xfffbfaf9);private val card=Color(0xfffefdfc);private val border=Color(0xffe6e0db);private val ink=Color(0xff1c130c);private val red=Color(0xffc90019)
@Composable internal fun OrdinaryPaymentScreen(refs:Boolean,onBack:(()->Unit)?,open:(String,String)->Unit,basis:PaymentBasis?=null,
 accept:((Choice,PaymentBasis,Double?)->Unit)?=null,inner:Boolean=false,entryReview:ManualRail?=null){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:OrdinaryPaymentViewModel=viewModel(key="ordinary-payment-options-"+refs+"-"+inner){OrdinaryPaymentViewModel(ctx,refs)}
 val s by vm.state.collectAsStateWithLifecycle();var registration by remember(vm){mutableStateOf(false)}
 var pickedRef by remember(vm){mutableStateOf<String?>(null)}
 var applied by remember(vm,entryReview){mutableStateOf(false)}
 val reviewedWhenAvailable=s.options?.manual?.let{entryReview?.configured(it.bKash,it.Nagad)}
 LaunchedEffect(s.options,entryReview){
  if(!refs && basis==null && !inner && entryReview!=null && !applied && s.options!=null && vm.isCurrentSession()) {
   applied=true
   if(reviewedWhenAvailable==true)vm.choose(if(entryReview==ManualRail.Bkash)Choice.Bkash else Choice.Nagad,null)
  }
 }
 val latestBasis by rememberUpdatedState(basis)
 DisposableEffect(vm){
  // Historical instrument data must not be restored from an unqualified old preferences key.
  ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE).edit().remove("native_payment_methods_cache").apply()
  val prefs=ZylodApp.instance.securePrefs;val change=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"){pickedRef=null;registration=false;applied=false;vm.load()}}
  prefs.registerOnSharedPreferenceChangeListener(change);vm.load();onDispose{prefs.unregisterOnSharedPreferenceChangeListener(change)}
 }
 BackHandler(enabled=registration||pickedRef!=null||inner){when{registration->registration=false;pickedRef!=null->pickedRef=null;else->onBack?.invoke()}}
 val heading=if(refs)t("পেমেন্ট পদ্ধতি যোগ","Add payment method")else t("পেমেন্ট পদ্ধতি","Payment method")
 val selected=s.choice
 Scaffold(containerColor=bg,contentColor=ink,topBar={Column{Row(Modifier.fillMaxWidth().heightIn(min=54.dp).padding(horizontal=8.dp),verticalAlignment=Alignment.CenterVertically){
  if(onBack!=null)IconButton(onClick={when{registration->registration=false;pickedRef!=null->pickedRef=null;else->onBack()}}){Icon(Icons.AutoMirrored.Outlined.ArrowBack,t("ফিরে যান","Back"))}
  Text(heading,fontSize=18.sp,fontWeight=FontWeight.Bold)
 };HorizontalDivider(color=border)}},bottomBar={
  val done=when{
   refs&&pickedRef!=null->t("পর্যালোচনা শেষ","Done") to {pickedRef=null}
   refs&&registration->t("ফিরে যান","Go back") to {registration=false}
   !refs && accept!=null&&basis!=null ->t("নিশ্চিত করুন","Confirm choice") to {vm.confirm(basis){c,money->if(latestBasis==basis)accept(c,basis,money)}}
   !refs && s.options!=null ->t("কার্টে পণ্য বেছে নিন","Choose cart items") to {open("cart","")}
   else->null
  }
  if(done!=null)Surface(color=card){Column{HorizontalDivider(color=border);Button(onClick=done.second,
   enabled=!s.busy&&(refs||accept==null||selected!=null&&eligible(selected,s.options,basis)&&s.reviewed==basis),shape=RoundedCornerShape(12.dp),colors=ButtonDefaults.buttonColors(containerColor=red),
   modifier=Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=14.dp,vertical=10.dp).heightIn(min=48.dp).testTag("method-confirm")){Text(done.first,color=Color.White,fontWeight=FontWeight.Bold)}}}
 }){pad->LazyColumn(Modifier.fillMaxSize().padding(pad).testTag(if(refs)"native-instrument-setup" else "native-ordinary-method"),contentPadding=PaddingValues(14.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
  if(s.busy)item("busy"){LinearProgressIndicator(Modifier.fillMaxWidth())}
  s.issue?.let{p->item("issue"){
   Text(when(p){MethodIssue.Login->t("নিজের অ্যাকাউন্টে লগইন করুন।","Sign in to your account.");MethodIssue.Buyer->t("এই বিকল্প ক্রেতার অর্ডারের জন্য।","Ordinary order payment options are for buyers.")
    MethodIssue.Change->t("সর্বশেষ তথ্য বদলেছে। আবার দেখে বেছে নিন।","The reviewed terms changed. Choose again.")
    MethodIssue.Limit->t("অনুরোধের সীমা শেষ। পরে আবার চেষ্টা করুন।","Request limit reached. Try later.");MethodIssue.Page->t("পরের পাতা পড়া যায়নি। আগের রেকর্ড রাখা আছে।","Could not load the next page. Earlier records are retained.")
    MethodIssue.Read->t("বর্তমান তথ্য পড়া যায়নি; কোনো পুরনো গোপন তথ্য দেখানো হয়নি।","Current records are unavailable. No private offline copy was used.")},color=red)
   if(p==MethodIssue.Login)TextButton(onClick={open("login","")},modifier=Modifier.heightIn(min=48.dp).testTag("method-login")){Text(t("লগইন","Sign in"))}
   else if(p!=MethodIssue.Buyer)TextButton(onClick={if(p==MethodIssue.Page)vm.next() else vm.load()}){Text(t("আবার পড়ুন","Retry"))}
  }}
  if(!refs&&s.options!=null){
   val options=s.options!!
   if(entryReview!=null && reviewedWhenAvailable==false)item("stale-manual"){Text(t("আগের স্থানীয় মাধ্যম এখন উপলভ্য নয়। নতুন পদ্ধতি দেখে নিন।","The previously reviewed local method is no longer available. Review the current options."))}
   item("intro"){Head(t("আপনার সুবিধামতো পেমেন্ট পদ্ধতি বাছুন","Choose how to pay"));Text(if(basis==null)t("কার্টের নির্দিষ্ট পণ্য বাছলে প্রদেয় মূল্য দেখা যাবে। এখানে কোনো অর্ডার বা পেমেন্ট তৈরি হয় না।","Select cart items to review an amount. Opening this screen does not create an order or payment.")
    else t("এই চেকআউটে পর্যালোচিত মূল্য: ","Reviewed checkout amount: ")+"৳"+homeNumber(basis.payable,l)+(if(basis.separateFreight)t(" · আলাদা ভাড়া অন্তর্ভুক্ত নয়"," · separate freight is not included")else ""))}
   items(Choice.entries.toList(),key={it.name}){c->
    val currently=selected==c
    OutlinedCard(Modifier.fillMaxWidth(),shape=RoundedCornerShape(14.dp),colors=CardDefaults.outlinedCardColors(containerColor=card),border=BorderStroke(if(currently)2.dp else 1.dp,if(currently)red else border)){
     Row(Modifier.fillMaxWidth().heightIn(min=60.dp).selectable(currently,role=Role.RadioButton,onClick={vm.choose(c,basis)}).padding(12.dp).testTag("method-option-"+c.name),verticalAlignment=Alignment.CenterVertically){
      RadioButton(currently,null);Spacer(Modifier.width(10.dp));Column{Text(c.localizedName(l),fontWeight=FontWeight.Bold);Text(c.status(options,basis,l),fontSize=13.sp)}
     }
    }
   }
   if(selected!=null&&s.reviewed!=basis)item("changed-basis"){Text(t("কার্ট, ঠিকানা বা মোট বদলেছে। পদ্ধতিটি আবার বেছে নিন।","The cart, destination or amount changed. Select a method again."),color=red)}
   if(selected!=null)item("review"){
    val c=selected
    Head(when(c){Choice.Wallet->t("ওয়ালেট পেমেন্ট পর্যালোচনা","Wallet review");Choice.Cod->t("ক্যাশ অন ডেলিভারি","Cash on delivery");else->t("ব্যাংক বা মোবাইল পদ্ধতি","Bank or mobile transfer")})
    Text(when(c){Choice.Wallet->t("চূড়ান্ত অর্ডার জমা ও সফল ডেবিটের আগে পরিশোধিত নয়।","Payment is not complete until the final order and its wallet debit are committed.")
     Choice.Cod->t("যোগ্যতা থাকলেও অর্ডার তৈরির সময় অপরিশোধিত থাকবে।","An eligible COD order is still unpaid when created.")
     else->t("পদ্ধতি বাছা টাকা পাঠানো নয়। প্রতিটি অর্ডারের নিজস্ব নির্দেশনা থেকে প্রাপকের হিসাব যাচাই করুন। রেফারেন্স জমা দিলেও তা যাচাই না হওয়া পর্যন্ত পাওনা কমে না।","Choosing a method does not transfer money. Verify the destination in that order’s instructions. A submitted reference does not reduce the balance before verification.")})
   }
   item("setup"){OutlinedButton(onClick={open("add-payment-method","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("open-instrument-setup")){Text(t("নতুন পদ্ধতি যোগ করুন","Add a payment method"))}}
  }
  if(refs&&s.refsRead)when{
   registration->item("setup-types"){Head(t("পেমেন্ট মাধ্যম যোগের ধরন","Payment setup types"))
    listOf(t("কার্ড","Card"),t("ব্যাংক হিসাব","Bank account"),t("মোবাইল ওয়ালেট","Mobile wallet")).forEach{Text(it+" · "+t("অনুমোদিত সংযোগ নেই","no approved enrollment"))}
    Text(t("অনুমোদিত সেবা সংযুক্ত না থাকায় অ্যাকাউন্ট নম্বর, কার্ড, সিভিভি বা পিন চাওয়া বা সংরক্ষণ করা হয় না। ওয়ালেটের অর্থায়ন অর্ডারের পেমেন্ট নয়।","Without an approved setup service, no account number, card data, CVV or PIN is requested or stored. Wallet funding is not an order payment."))
    OutlinedButton(onClick={open("upi-payment-setup","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("open-digital-setup")){Text(t("ডিজিটাল পেমেন্ট সেটআপ","Digital payment setup"))}
    OutlinedButton(onClick={open("credit-debit-cards","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("open-card-register")){Text(t("সংরক্ষিত কার্ডসমূহ","Saved card references"))}
   }
   pickedRef!=null->item("saved-review"){val ref=s.saved.singleOrNull{it.id==pickedRef}
    Head(t("সংরক্ষিত মাধ্যমের পর্যালোচনা","Review saved reference"))
    if(ref!=null){Text(ref.label(l),fontWeight=FontWeight.Bold);Text(t("নথিটি সংরক্ষিত। প্রদানকারী যাচাই, টোকেন বা টাকা কাটার অনুমতি এই রেকর্ড প্রমাণ করে না।","The record is saved. It does not prove provider verification, a token, or permission to charge."))
     OutlinedButton(onClick={open("payment-methods-detail","id="+Uri.encode(ref.id))}){Text(t("নিজস্ব রেকর্ডের বিস্তারিত","Open my record"))}}
   }
   else->{
    item("enrollment"){Head(t("যাচাইকৃত পেমেন্টের তথ্য","Verified payment setup"));Text(t("নতুন মাধ্যম সংযুক্ত করার অনুমোদিত সেবা বর্তমানে চালু নেই।","Approved enrollment for new instruments is not available."))
     OutlinedButton(onClick={registration=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("review-setup-types")){Text(t("পদ্ধতির ধরন","Setup types"))}}
    item("saved-heading"){Head(t("আগের সংরক্ষিত রেকর্ড","Previously saved references"));if(s.saved.isEmpty())Text(t("কোনো সংরক্ষিত রেকর্ড নেই।","No saved references."))}
    items(s.saved,key={it.id}){ref->OutlinedButton(onClick={pickedRef=ref.id},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("saved-method-"+ref.id)){Text(ref.label(l))}}
    if(s.next!=null)item("more"){TextButton(onClick=vm::next,enabled=!s.busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t("আরও রেকর্ড দেখুন","More saved references"))}}
   }
  }
 }}
}
@Composable private fun Head(s:String){Text(s,fontSize=20.sp,fontWeight=FontWeight.Bold)}
private fun Choice.localizedName(l:ZylodLanguage)=when(this){Choice.Wallet->l.choose("ওয়ালেট","Wallet");Choice.Bank->l.choose("ব্যাংক ট্রান্সফার","Bank transfer");Choice.Bkash->l.choose("বিকাশ","bKash");Choice.Nagad->l.choose("নগদ","Nagad");Choice.Cod->l.choose("ক্যাশ অন ডেলিভারি","Cash on delivery")}
private fun Choice.status(v:ChoiceData,b:PaymentBasis?,l:ZylodLanguage)=when(this){
 Choice.Wallet->{val w=v.wallet!!;when(w.state){"recorded"->l.choose("উপলভ্য ","Available ")+"৳"+homeNumber(w.available!!,l)+(if(b!=null&&w.available<b.payable)l.choose(" · অপর্যাপ্ত"," · insufficient")else "")
  "incompatible"->l.choose("এই ওয়ালেট থেকে টাকায় মূল্য যাচাই করা যায় না।","This wallet cannot be priced in BDT.");"not_opened"->l.choose("কোনো ওয়ালেট নথিভুক্ত নেই।","No wallet is recorded.");else->l.choose("উপলভ্য ব্যালান্স জানা যায়নি।","Available balance is unknown.")}}
 Choice.Cod->if(v.codEligible==true)l.choose("অ্যাকাউন্টের যোগাযোগ যাচাই করা আছে।","The account has a verified contact.")else l.choose("যাচাইকৃত ইমেইল বা মোবাইল প্রয়োজন।","Requires a verified email or phone.")
 else->{val active=when(this){Choice.Bank->v.manual?.bank;Choice.Bkash->v.manual?.bKash;else->v.manual?.Nagad}
  if(active==true)l.choose("গ্রহণের হিসাব কনফিগার করা আছে।","Receiving account configured.")else l.choose("গ্রহণের হিসাব কনফিগার করা নেই।","No configured receiving account.")}
}
private fun MaskedReference.label(l:ZylodLanguage):String{
 val n=when(type){"bKash"->l.choose("বিকাশ","bKash");"Nagad"->l.choose("নগদ","Nagad");"credit","debit","card"->l.choose("কার্ড","Card");"bank"->l.choose("ব্যাংক","Bank");"other"->l.choose("অন্য মাধ্যম","Other");else->type}
 return n+(lastFour?.let{" · •••• "+l.digits(it)}?:l.choose(" · শেষ চার সংখ্যা নেই"," · last four unavailable"))+(if(defaultReference==true)l.choose(" · ডিফল্ট রেকর্ড"," · default reference")else "")
}
