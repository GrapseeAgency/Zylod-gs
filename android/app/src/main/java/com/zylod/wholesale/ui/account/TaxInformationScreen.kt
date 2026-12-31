package com.zylod.wholesale.ui.account
import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*

@Composable private fun TaxNumField(value:String,go:(String)->Unit){
 val t=LocalZylodLanguage.current::choose
 OutlinedTextField(value,{go(it.take(32))},label={Text(t("নতুন টিআইএন","New TIN"))},singleLine=true,visualTransformation=PasswordVisualTransformation(),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.NumberPassword),modifier=Modifier.fillMaxWidth().testTag("tax-private-input"))
 if(value.isNotEmpty()&&normalizeTin(value)==null)Text(t("বাংলা বা ইংরেজিতে ঠিক ১২টি অঙ্ক লিখুন।","Enter exactly 12 Bangla or Latin digits."),color=MaterialTheme.colorScheme.error)
}
private fun taxRecordState(status:String?,l:ZylodLanguage)=when(status){"approved","verified"->l.choose("মার্কেটপ্লেসে যাচাইকৃত","Marketplace verified");"under_review"->l.choose("মার্কেটপ্লেসে পর্যালোচনাধীন","Under marketplace review");"pending"->l.choose("পর্যালোচনা অপেক্ষমাণ","Review pending");"rejected"->l.choose("মার্কেটপ্লেস পর্যালোচনায় প্রত্যাখ্যাত","Rejected in marketplace review");null->l.choose("নথিভুক্ত নেই","Not recorded");else->l.choose("অন্য নথিভুক্ত অবস্থা","Other recorded status")}
@Composable fun TaxInformationScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,start:String="root"){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:TaxRegisterViewModel=viewModel(key="owner-tax-100-"+start){TaxRegisterViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val sec=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val o=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
  sec.registerOnSharedPreferenceChangeListener(o);cfg.registerOnSharedPreferenceChangeListener(o);vm.load();onDispose{sec.unregisterOnSharedPreferenceChangeListener(o);cfg.unregisterOnSharedPreferenceChangeListener(o)}}
 val p=s.owner?.takeIf{vm.active()};val v=s.view?.takeIf{p!=null&&it.ownerId==p.id};val pending=s.pending?.takeIf{p!=null&&it.ownerId==p.id};val ack=s.receipt?.takeIf{p!=null&&it.ownerId==p.id}
 var panel by rememberSaveable(p?.id,start){mutableStateOf(start)};var draft by remember(p?.id,start){mutableStateOf("")};var basis by remember(p?.id){mutableStateOf<TaxBasis?>(null)};var consent by remember(p?.id){mutableStateOf(false)}
 val business=p?.let{if(it.userType=="supplier")it.supplierProfile?.companyName else it.buyerProfile?.businessName}?.takeIf{it.isNotBlank()};val doc=s.detail?.takeIf{v!=null}
 fun back(){when(panel){"detail"->panel="docs";"review"->{panel="edit";consent=false};start->onBack?.invoke();else->{panel=start;draft="";consent=false}}};BackHandler(enabled=panel!=start&&pending==null){back()}
 val action=when{s.busy->t("পড়া হচ্ছে","Loading");s.guest->t("প্রবেশ করুন","Sign in");s.issue=="role"->t("ফিরে যান","Back");ack!=null->t("বর্তমান তথ্য পড়ুন","Read current record");pending!=null->t("মূল রসিদ পড়ুন","Read original receipt");v==null->t("আবার পড়ুন","Try again");panel=="root"->if(v.canAmend)t("পরিবর্তন পর্যালোচনা","Review an amendment")else t("নথির অবস্থা দেখুন","View document status");panel=="edit"->t("পরবর্তী ধাপ","Next step");panel=="review"->t("পর্যালোচিত তথ্য সংরক্ষণ","Save reviewed reference");else->t("ফিরে যান","Back")}
 AuthReferenceFrame(t("করসংক্রান্ত তথ্য","Tax information"),{back()},action,{
   when{s.guest->openPage("login","");s.issue=="role"->back();ack!=null->{draft="";vm.done()};pending!=null->vm.recover();v==null->vm.load();panel=="root"->{if(v.canAmend){draft="";basis=v.basis;consent=false;panel="edit"}else openPage("tax-compliance-guide","")};panel=="edit"->{basis=v.basis;consent=false;panel="review"};panel=="review"->{val b=basis;if(b==null||v.basis!=b){basis=v.basis;consent=false;panel="edit"}else if(consent)vm.submit(b,draft)};else->back()}
 },enabled=!s.busy&&(pending!=null||p==null||v==null||when(panel){"edit"->normalizeTin(draft)!=null;"review"->consent||basis!=v.basis;else->true}),busy=s.busy,onMore=if(v!=null&&panel=="root"&&pending==null)({openPage("tax-compliance-guide","")})else null){
 when{
  s.busy->Text(t("নিজের প্রতিষ্ঠানের নথি পড়া হচ্ছে…","Reading your business record…"))
  s.guest->Text(t("নিজের কর তথ্য দেখতে প্রবেশ করুন।","Sign in to read your own tax information."))
  s.issue=="role"->Text(t("এই ভূমিকায় কর নিবন্ধন সমর্থিত নয়।","This role has no tax register."))
  ack!=null->{LaunchedEffect(ack.id){draft="";consent=false};Text(t("মূল পরিবর্তনের রসিদ","Original amendment receipt"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("tax-original"));ProfileCard{ProfileFact(t("নথিভুক্ত পরিচয়","Filed reference"),l.digits(ack.result.masked.orEmpty()));ProfileFact(t("আগের রেকর্ড","Previous reference"),ack.previous.masked?.let(l::digits)?:t("ছিল না","None"));ProfileFact(t("পরিবর্তনের পরের অবস্থা","Supplier status at filing"),taxRecordState(ack.verificationAfter,l));ProfileFact(t("পুনঃপর্যালোচনার নথি","Documents needing review"),l.digits(ack.documentsRequiringReview.toString()));Text(ack.id)};Text(t("এই রসিদ কর কর্তৃপক্ষের সনদ নয়।","This is not a tax authority certificate."));v?.let{ProfileFact(t("বর্তমান পরিচয়","Current reference"),it.maskedTaxId?.let(l::digits)?:t("নেই","None"))}}
  pending!=null->{Text(t("জমার ফল অনিশ্চিত। নম্বর না পাঠিয়ে মূল রসিদ যাচাই করুন।","The filing outcome is uncertain. Check the original receipt without sending the number."));if(s.missing){TaxNumField(draft){draft=it};OutlinedButton(onClick={vm.retry(draft)},enabled=normalizeTin(draft)!=null){Text(t("একই পর্যালোচিত নম্বর আবার পাঠান","Retry the identical reviewed number"))}}}
  v==null->Text(t("কর নিবন্ধনের বর্তমান অবস্থা পড়া যায়নি। কোনো নম্বর বা অনুমোদন অনুমান করা হয়নি।","Could not read your tax register. No number or approval was assumed."))
  panel=="root"->{Text(t("আপনার প্রতিষ্ঠানের কর তথ্য","Your business tax information"),fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleLarge,modifier=Modifier.testTag("tax-register"))
   AccountRow(t("টিআইএন","TIN"),v.maskedTaxId?.let(l::digits)?:t("নথিভুক্ত নেই","Not recorded"),"FileText","tax-open-tin"){if(v.canAmend){basis=v.basis;panel="edit";consent=false}else panel="limits"}
   AccountRow(t("বিআইএন","BIN"),t("সংরক্ষণ সমর্থিত নয়","Storage not supported"),"Info","tax-bin"){panel="limits"}
   AccountRow(t("ব্যবসার নাম","Business name"),business?:t("নথিভুক্ত নেই","Not recorded"),"User","tax-business"){openPage("business-profile","")}
   AccountRow(t("প্রমাণপত্র","Supporting documents"),l.digits(v.documentCount.toString())+" · "+t("বেসরকারি নথির অবস্থা","Private document records"),"FileText","tax-docs"){openPage("tax-compliance-guide","")}}
  panel=="edit"->{Text(t("কর শনাক্তকরণ তথ্য","Tax identification information"),fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleLarge);TaxNumField(draft){draft=it};ProfileCard{ProfileFact(t("বর্তমান নম্বর","Current number"),v.maskedTaxId?.let(l::digits)?:t("নেই","None"));ProfileFact(t("নির্বাচিত ব্যবসা","Selected business"),business?:t("নথিভুক্ত নেই","Not recorded"))};AccountRow(t("সনদের নথি","Certificate records"),t("ব্যক্তিগত নথি আলাদা","Private evidence is separate"),"FileText","tax-from-edit-docs"){openPage("tax-compliance-guide","")}}
  panel=="review"->{Text(t("টিআইএন পরিবর্তনের পর্যালোচনা","Review TIN amendment"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("tax-review"));ProfileCard{ProfileFact(t("ব্যবসা","Business"),business?:t("নেই","Not recorded"));ProfileFact(t("পর্যালোচিত পুরনো নম্বর","Reviewed old number"),basis?.masked?.let(l::digits)?:t("নেই","None"));ProfileFact(t("নতুন নম্বর","New number"),normalizeTin(draft)?.let{"••••"+l.digits(it.takeLast(4))}?:t("অনুপলভ্য","Unavailable"));ProfileFact(t("বর্তমান প্রতিষ্ঠান যাচাই","Current supplier review"),taxRecordState(basis?.verificationStatus,l))}
   Text(t("নতুন টিআইএন দেওয়া হলে প্রতিষ্ঠানের অনুমোদন ও সংশ্লিষ্ট সনদ আবার মার্কেটপ্লেসের পর্যালোচনায় যেতে পারে। এটি নিজে দেওয়া তথ্য, কর্তৃপক্ষের যাচাই নয়।","Changing this reference can return supplier approval and related certificates to marketplace review. This is self-reported, not issuer-verified."));Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Checkbox(consent,{consent=it},Modifier.testTag("tax-confirm-review"));Text(t("পুনঃপর্যালোচনার শর্ত বুঝেছি","I understand the re-review consequence"))};if(basis!=v.basis)Text(t("রেকর্ড বদলেছে। আবার পর্যালোচনা করুন।","The record has changed. Review it again."))}
  panel=="docs"->{Text(t("কর নথির যাচাই","Tax document review"),fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleLarge,modifier=Modifier.testTag("tax-doc-list"));Text(t("শুধু আপনার প্রতিষ্ঠানের টিআইএন সনদের নথি। কোনো ফাইল খোলা হয়নি।","Only your own TIN certificate records. No file was opened."));if(v.documentCount==0)Text(t("টিআইএন সনদের রেকর্ড নেই।","No TIN certificate on record."));for((i,d)in s.docs.withIndex())AccountRow(t("টিআইএন সনদ","TIN certificate"),taxRecordState(d.status,l)+" · "+(verificationDhakaTime(d.uploadedAt)?.let(l::digits)?:t("সময় অনুপলভ্য","Time unavailable")),"FileText","tax-doc-"+i){panel="detail";vm.select(d.id)}
   if(s.cursor!=null)OutlinedButton(onClick=vm::more,modifier=Modifier.testTag("tax-more")){Text(t("আগের নথি দেখুন","Load older documents"))}
   AccountRow(t("ব্যক্তিগত নথি জমা","Submit private evidence"),t("নতুন নথি আগের প্রমাণকে নিঃশব্দে সরাবে না","A new filing must not silently replace earlier evidence"),"FileText","tax-upload-scope"){panel="upload"}}
  panel=="detail"->{Text(t("কর নথির যাচাই","Tax document review"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("tax-doc-detail"));if(doc==null)Text(t("নির্বাচিত নথির বর্তমান তথ্য অনুপলভ্য।","Current evidence for the selected document is unavailable."))else{ProfileCard{ProfileFact(t("অবস্থা","Status"),taxRecordState(doc.status,l));ProfileFact(t("রেফারেন্স","Reference"),doc.id);ProfileFact(t("জমা (ঢাকা)","Filed (Dhaka)"),verificationDhakaTime(doc.uploadedAt)?.let(l::digits)?:t("নেই","Not recorded"));ProfileFact(t("পর্যালোচনা (ঢাকা)","Reviewed (Dhaka)"),verificationDhakaTime(doc.reviewedAt)?.let(l::digits)?:t("নেই","Not recorded"))}
   Text(t("নথির অবস্থা মার্চেন্ট যাচাইয়ের জন্য। সরকারি অনুমোদন, রিটার্ন জমা বা কর ছাড় নিশ্চিত করে না।","This is a marketplace review record. It does not establish government approval, a tax return, or an exemption."));AccountRow(t("টিকিটে সহায়তা চান","Ask for help in a ticket"),t("নথির রেফারেন্স রাখুন, ফাইল বা নম্বর নয়","Carry the document reference only, not its bytes or tax number"),"FileText","tax-support"){val k=vm.prepareSupport(doc.id);if(k!=null)openPage("submit-ticket","taxDraft="+k)}}}
  panel=="upload"->Text(t("এই সংস্করণে আগের প্রমাণ অক্ষত রেখে নতুন সনদ জমা যাচাই করা যায়নি। ব্যক্তিগত নথি সাধারণ টিকিটে সংযুক্ত করবেন না।","An evidence-preserving certificate submission is not available here yet. Do not attach private documents to a general ticket."))
  else->Text(t("বিআইএন, কর ছাড় বা সরকারি যাচাই নথিভুক্ত করার সমর্থিত ব্যবস্থা নেই। এখানে করবিষয়ক পরামর্শ দেওয়া হয় না।","There is no supported BIN, exemption or tax-authority verification filing here. This is not tax advice."))
 }
 if(s.issue=="storage")Text(t("মূল জমার নিরাপদ তথ্য রাখা যায়নি। কোনো পরিবর্তন পাঠানো হয়নি।","Could not retain the secure filing marker. No change was sent."))
 if(s.issue=="mismatch")Text(t("আগের পর্যালোচিত নম্বর মেলেনি। কোনো পরিবর্তন পাঠানো হয়নি।","The earlier reviewed number was not matched. Nothing was sent."))
 if(s.issue=="changed"||s.issue=="unchanged"){Text(if(s.issue=="unchanged")t("এই নম্বরটি ইতিমধ্যে সংরক্ষিত। নতুন রসিদ তৈরি হয়নি।","This number is already recorded. No new receipt was created.")else t("পর্যালোচিত তথ্য বদলেছে। আবার বর্তমান অবস্থা দেখুন।","The reviewed context changed. Read the current state again."));TextButton(onClick={basis=v?.basis;draft="";consent=false;panel=start}){Text(t("বর্তমান তথ্য দেখুন","View current record"))}}
 if(s.issue=="page")Text(t("পরের পাতা পড়া যায়নি। আগের নথি রাখা হয়েছে।","Could not read the next page. Existing records were kept."))
 }
}
