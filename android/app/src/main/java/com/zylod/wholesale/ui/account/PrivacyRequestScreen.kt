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
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*

private val requestNames=mapOf("access" to ("আমার তথ্য দেখতে চাই" to "Access my data"),"portability" to ("তথ্যের কপি চাই" to "Request a portable copy"),"rectification" to ("তথ্য সংশোধন" to "Correct information"),"deletion" to ("মুছে ফেলার অনুরোধ" to "Request erasure"),"restriction" to ("ব্যবহার সীমিত করতে চাই" to "Request restricted use"),"objection" to ("ব্যবহারে আপত্তি" to "Object to use"))
private val obNames=mapOf("active_listing" to ("সক্রিয় পণ্যের তালিকা" to "Active listing"),"nonzero_wallet" to ("ওয়ালেটে অবশিষ্ট অঙ্ক" to "Nonzero wallet"),"pending_withdrawal" to ("অপেক্ষমাণ উত্তোলন" to "Pending withdrawal"),"open_shipment" to ("অসমাপ্ত চালান" to "Open shipment"),"unreconciled_payment" to ("অসমন্বিত পেমেন্ট" to "Unreconciled payment"),"held_escrow" to ("আটক এসক্রো" to "Held escrow"),"open_return" to ("চলমান ফেরত" to "Open return"),"open_dispute" to ("চলমান বিরোধ" to "Open dispute"),"open_sample" to ("অসমাপ্ত নমুনা" to "Open sample"))
private fun pairName(k:String,m:Map<String,Pair<String,String>>,l:ZylodLanguage)=m[k]?.let{l.choose(it.first,it.second)}?:l.choose("নির্দিষ্ট নয়","Unspecified")
@Composable internal fun PrivacyRequestScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,entry:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:PrivacyIntakeViewModel=viewModel(key="owner-rights-intake-"+entry){PrivacyIntakeViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val sec=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val o=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
  sec.registerOnSharedPreferenceChangeListener(o);cfg.registerOnSharedPreferenceChangeListener(o);vm.load();onDispose{sec.unregisterOnSharedPreferenceChangeListener(o);cfg.unregisterOnSharedPreferenceChangeListener(o)}}
 val v=s.view?.takeIf{vm.active()};val deletion=entry!="rights";val initial=if(entry=="impact")"impact"else "main"
 var panel by rememberSaveable(entry,v?.ownerId){mutableStateOf(initial)};var kind by rememberSaveable(entry,v?.ownerId){mutableStateOf(if(deletion)"deletion"else "access")};var consent by rememberSaveable(entry,v?.ownerId){mutableStateOf(false)}
 var reviewed by remember(entry,v?.ownerId){mutableStateOf<RightsContext?>(null)};var selection by remember(entry,v?.ownerId){mutableStateOf<PrivacyFiling?>(null)}
 fun back(){when{panel=="item"->{selection=null;panel="history"};panel!=initial->panel=initial;else->onBack?.invoke()}}
 BackHandler(enabled=panel!=initial){back()}
 LaunchedEffect(s.issue,v?.review){if(s.issue=="changed"||s.issue=="reauth"){reviewed=null;consent=false;panel=if(s.issue=="reauth")"reauth"else "main"}}
 fun history(){panel="history";vm.history("reviewed")}
 val row=s.original?:selection?.takeIf{panel=="item"&&it in s.entries}
 val action=when{s.loading->t("পড়া হচ্ছে","Loading");s.guest->t("প্রবেশ করুন","Sign in");v==null->t("আবার পড়ুন","Try again");s.original!=null->t("বর্তমান পছন্দে ফিরুন","Return to requests");s.pending!=null->t("মূল রসিদ খুঁজুন","Check original receipt");panel=="reauth"->if(v.reauthentication.recent)t("পর্যালোচনায় ফিরুন","Return to review")else t("নিজের হিসাবে আবার প্রবেশ করুন","Sign in again");panel=="review"->t("শুধু অনুরোধটি জমা দিন","File the request only");panel in setOf("impact","history","item","menu")->t("ফিরে যান","Back");else->t("অনুরোধ পর্যালোচনা করুন","Review request")}
 AuthReferenceFrame(if(deletion)t("অ্যাকাউন্ট মোছার অনুরোধ","Account erasure request")else t("আমার ডেটা ও অধিকার","My data and rights"),{back()},action,{
  when{s.guest->openPage("login","");v==null->vm.load();s.original!=null->{vm.done();panel=initial;consent=false};s.pending!=null->vm.recover();panel=="reauth"->{if(v.reauthentication.recent){reviewed=v.review;panel="review"}else openPage("login","")};panel=="review"->{val c=reviewed;if(c!=null&&c==v.review&&consent&&v.reauthentication.recent)vm.file(kind,c,consent)else if(!v.reauthentication.recent)panel="reauth"};panel in setOf("impact","history","item","menu")->back();else->{reviewed=v.review;consent=false;panel=if(v.reauthentication.recent)"review"else "reauth"}}
 },enabled=!s.loading&&(panel!="review"||consent||s.guest||v==null||s.pending!=null),busy=s.loading,onMore=if(v!=null&&s.pending==null&&panel==initial)({panel="menu"})else null){
  when{
   s.loading->Text(t("নিজস্ব রেকর্ড যাচাই করা হচ্ছে…","Checking your account…"))
   s.guest->Text(t("এই অনুরোধ শুধু নিজের অ্যাকাউন্ট থেকে করা যায়।","Sign in to file a request for your own account."))
   v==null->Text(t("নিজস্ব যাচাইয়ের তথ্য পড়া যায়নি। কিছু জমা দেওয়া হয়নি।","Could not read the review context. Nothing was filed."))
   row!=null->{Text(t("অনুরোধের অবস্থা","Request status"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("rights-original"))
    ProfileCard{ProfileFact(t("বিষয়","Type"),pairName(row.requestType,requestNames,l));ProfileFact(t("রেকর্ড","Reference"),row.id);row.ticketId?.let{ProfileFact(t("সহায়তা টিকিট","Support ticket"),it)};verificationDhakaTime(row.filedAt)?.let{ProfileFact(t("জমা (ঢাকা)","Filed (Dhaka)"),l.digits(it))}
     ProfileFact(t("অনুরোধের উৎস","Source"),if(row.legacy==true)t("আগের যোগাযোগ ফর্ম","Historical contact form")else t("নিজের পর্যালোচিত অনুরোধ","Owner-reviewed filing"))
     ProfileFact(t("ফল","Fulfillment"),t("কপি তৈরি, তথ্য মোছা বা অ্যাকাউন্ট বন্ধের প্রমাণ নেই","No confirmed export, erasure or deactivation"))}
    if(row.ticketId!=null){OutlinedButton({vm.checkStatus(row)},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("rights-ticket-status")){Text(t("এই টিকিটের বর্তমান অবস্থা পড়ুন","Read current ticket status"))};s.currentTicket?.takeIf{it.id==row.ticketId}?.let{tk->ProfileFact(t("সহায়তা টিকিট (বর্তমান)","Support ticket (current)"),when(tk.status){"open"->t("খোলা","Open");"closed"->t("বন্ধ","Closed");"resolved"->t("সমাধান হিসেবে চিহ্নিত","Marked resolved");"in_progress"->t("চলমান","In progress");else->tk.status});Text(t("টিকিট বন্ধ হলেও তথ্য মুছে যাওয়ার প্রমাণ নয়।","A closed ticket is not evidence that your data was erased."))}}
    if(row.legacy==true)Text(t("পুরনো জমার জন্য নতুন টিকিট বা রসিদ বানানো হয়নি।","No new ticket or receipt was created for the earlier submission."))
    if(s.issue=="ticket")Text(t("টিকিটের বর্তমান অবস্থা জানা যায়নি।","Current ticket status is unavailable."))}
   s.pending!=null->{Text(t("আগের জমার ফল অনিশ্চিত। রসিদ দেখা নতুন অনুরোধ তৈরি করে না।","The earlier filing is uncertain. Checking its receipt does not file again."));if(s.missing)OutlinedButton({vm.retry()}){Text(t("এখনো রসিদ নেই: একই অনুরোধ আবার পাঠান","No receipt yet: retry identical request"))}}
   panel=="history"->{Text(t("আমার আগের অনুরোধ","My earlier requests"),fontWeight=FontWeight.Bold);for(rail in listOf("reviewed","legacy"))TextButton({vm.history(rail)},Modifier.heightIn(min=48.dp)){Text((if(s.rail==rail)"✓ "else "")+if(rail=="reviewed")t("পর্যালোচিত জমা","Reviewed filings")else t("আগের যোগাযোগ ফর্ম","Historical contact forms"))}
    if(s.historyRead&&s.entries.isEmpty())Text(t("এই তালিকায় কোনো অনুরোধ নেই।","No submissions in this list."));s.entries.forEach{f->AccountRow(pairName(f.requestType,requestNames,l),verificationDhakaTime(f.filedAt)?.let(l::digits),"FileText","rights-history-"+f.id){selection=f;panel="item"}}
    if(s.after!=null)OutlinedButton({vm.history(s.rail,true)}){Text(t("আরও পুরনো অনুরোধ","Older requests"))};if(s.issue=="history")TextButton({vm.history(s.rail,s.after!=null)}){Text(t("আবার পড়ুন","Read again"))}}
   panel=="menu"->{AccountRow(t("আগের অনুরোধ","Request history"),null,"ListChecks","rights-history"){history()};AccountRow(t("প্রকাশিত গোপনীয়তা নীতি","Published privacy policy"),null,"FileText","rights-policy"){openPage("privacy-policy","")};AccountRow(t("অনুরোধের প্রভাব","Effects of filing"),null,"Shield","rights-effects"){panel="impact"}}
   panel=="reauth"->{Text(t("পরিচয় আবার যাচাই","Confirm your identity again"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("rights-reauth"));ProfileCard{ProfileFact(t("সাম্প্রতিক সাইন-ইন","Recent sign-in"),if(v.reauthentication.recent)t("যাচাইকৃত","Confirmed")else t("প্রয়োজন","Required"));ProfileFact(t("পরিচয় যাচাই","Verification method"),t("অ্যাপের সুরক্ষিত প্রবেশপথ","App sign-in screen"))};Text(t("এই ফর্মে পাসওয়ার্ড বা পরিচয়পত্র জমা দেবেন না। প্রবেশের পরে অনুরোধটি আবার পর্যালোচনা করুন; স্বয়ংক্রিয় জমা হয় না।","Do not enter credentials or identity documents in this form. After signing in, review your request again. It is not sent automatically."))}
   panel=="impact"||panel=="review"->{Text(if(panel=="review")t("জমার আগে পর্যালোচনা","Review before filing")else t("অনুরোধের প্রভাব","Effects of your request"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    ProfileCard{ProfileFact(t("অনুরোধ","Request"),pairName(kind,requestNames,l));ProfileFact(t("যাঁরা দেখতে পাবেন","Who can see it"),t("নিজে ও সহায়তা প্রশাসক","You and support administrators"));ProfileFact(t("অ্যাকাউন্ট","Account"),t("এখনই বন্ধ বা মুছে যাবে না","Not immediately deactivated or erased"));ProfileFact(t("রেকর্ড","Records"),t("স্বয়ংক্রিয় কপি, মোছা বা নির্দিষ্ট সময়ের প্রতিশ্রুতি নেই","No automatic export, erasure or promised deadline"))}
    if(v.review.obligationIndicators.isEmpty())Text(t("যাচাই করা বাণিজ্যিক রেকর্ডে কোনো সূচক মেলেনি। এটি সব দায়মুক্তির সনদ নয়।","No indicators in the checked trade records. This does not establish that all obligations are clear."))else {Text(t("পর্যালোচনার জন্য নথিভুক্ত বিষয়","Recorded items for review"));v.review.obligationIndicators.forEach{Text("• "+pairName(it,obNames,l))}}
    if(v.review.policyRevisionId==null)Text(t("পর্যালোচনায় কোনো প্রকাশিত নীতির সংস্করণ নথিভুক্ত নেই।","No published policy revision was recorded for this review."));TextButton({openPage("privacy-policy","")}){Text(t("প্রকাশিত গোপনীয়তা নীতি","Published privacy policy"))}
    if(panel=="review")Surface(onClick={consent=!consent},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("rights-consent"),shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){Row(Modifier.padding(8.dp),verticalAlignment=Alignment.CenterVertically){Checkbox(consent,null);Text(t("বুঝেছি: শুধু পর্যালোচনার অনুরোধ জমা দিচ্ছি।","I understand: this files a request for review only."))}}}
   else->{if(deletion){Text(t("মুছে ফেলার আগে যা জানা দরকার","Before requesting erasure"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
     Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center){Surface(shape=RoundedCornerShape(14.dp),color=MaterialTheme.colorScheme.errorContainer){Icon(ZylodIcons.glyph("AlertTriangle"),null,modifier=Modifier.padding(12.dp).size(26.dp))}}
     ProfileCard{ProfileFact(t("অর্ডারের ইতিহাস","Order history"),t("প্রযোজ্য নীতি ও দায় পর্যালোচনা হবে","Applicable policy and obligations require review"));ProfileFact(t("ব্যক্তিগত তথ্য","Personal data"),t("মুছে ফেলার অনুরোধ জমা হবে, এখনই মোছা নয়","A request is filed, not immediate erasure"))}
     AccountRow(t("অ্যাকাউন্ট মোছার প্রভাব","Effects of a deletion request"),null,"Shield","rights-effects"){panel="impact"}}
    else{Text(t("আমার ডেটা ও অধিকার","My data and rights"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold);for(k in v.requestTypes){Surface(onClick={kind=k},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("rights-kind-"+k),shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,if(k==kind)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){Row(Modifier.padding(8.dp),verticalAlignment=Alignment.CenterVertically){RadioButton(k==kind,null);Text(pairName(k,requestNames,l))}}}}
    AccountRow(t("আগের অনুরোধ ও অবস্থা","Previous requests and status"),null,"ListChecks","rights-history"){history()};if(s.issue=="changed")Text(t("নীতির সংস্করণ বা রেকর্ড বদলেছে। নতুন প্রসঙ্গ দেখে আবার সম্মতি দিন।","The policy or records changed. Review the new context before confirming."));if(s.issue=="storage")Text(t("এই ডিভাইসে রসিদের কী রাখা যায়নি। অনুরোধ পাঠানো হয়নি।","The original key could not be saved. No request was sent."))
   }
  }
 }
}
