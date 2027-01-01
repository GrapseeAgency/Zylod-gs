package com.zylod.wholesale.ui.seller

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.finance.StatementLabels
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*

private fun businessName(id:String,l:ZylodLanguage)=when(id){"manufacturer"->l.choose("উৎপাদক","Manufacturer");"wholesaler"->l.choose("পাইকার","Wholesaler");"distributor"->l.choose("পরিবেশক","Distributor");else->l.choose("অন্যান্য","Other")}
private fun masked(value:String,l:ZylodLanguage)=if(value.length>=4)"•••• "+l.digits(value.takeLast(4))else l.choose("নম্বর গোপন","Number hidden")
private fun appState(id:String,l:ZylodLanguage)=when(id){"approved","accepted"->l.choose("বাজারের পর্যালোচনায় গৃহীত","Accepted in marketplace review");"rejected"->l.choose("পর্যালোচনায় গৃহীত হয়নি","Not accepted in marketplace review");else->l.choose("বাজারের পর্যালোচনাধীন","Awaiting marketplace review")}
private fun policyName(k:String,l:ZylodLanguage)=when(k){"terms_of_service"->l.choose("ব্যবহারের শর্ত","Terms of service");"privacy_policy"->l.choose("গোপনীয়তা নীতি","Privacy policy");else->l.choose("পাইকারি বাণিজ্যের শর্ত","Wholesale terms")}
@Composable private fun AppEntry(value:String,label:String,tag:String,max:Int,set:(String)->Unit){
 OutlinedTextField(value=value,onValueChange={if(it.length<=max)set(it)},singleLine=true,label={Text(label)},modifier=Modifier.fillMaxWidth().testTag(tag))
}
@Composable private fun ExplicitConsent(value:Boolean,label:String,tag:String,set:(Boolean)->Unit){Row(Modifier.fillMaxWidth()){Checkbox(checked=value,onCheckedChange=set,modifier=Modifier.testTag(tag));Text(label,Modifier.weight(1f).padding(top=8.dp))}}
@Composable internal fun SellerApplicationScreen(onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val dates=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val route=remember(query){query.removePrefix("?").let{q->Uri.parse("https://apply.invalid/"+if(q.isEmpty())""else"?"+q)}}
 val id=route.getQueryParameter("documentId");val mode=route.getQueryParameter("view")?:if(id!=null)"history"else"landing"
 val valid=route.queryParameterNames.all{it in setOf("view","documentId")&&route.getQueryParameters(it).size==1}
 val vm:SellerApplicationViewModel=viewModel(key="native-private-seller-application"){SellerApplicationViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 fun start(){vm.enter(if(valid)mode else "invalid",id)}
 DisposableEffect(query){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k in setOf("auth_token","native_base_url"))start()}
  auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);start();onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 val live=vm.live()&&s.owner!=null;val book=s.book?.takeIf{live};val f=s.frozen?.takeIf{live&&it.owner==s.owner};val orig=s.original?.takeIf{f?.let(it::matches)==true};val p=s.preview?.takeIf{book!=null&&it.valid(book,it.intent)}
 val app=book?.application;val doc=s.records.singleOrNull()?.takeIf{live&&it.id==s.id}
 var policy by remember(p?.reviewKey,s.stage){mutableStateOf<String?>(null)};var seen by remember(p?.reviewKey,s.stage){mutableStateOf(emptySet<String>())}
 var privateYes by remember(p?.reviewKey,s.stage){mutableStateOf(false)};var policyYes by remember(p?.reviewKey,s.stage){mutableStateOf(false)};var roleYes by remember(p?.reviewKey,s.stage){mutableStateOf(false)}
 var pendingPick by remember{mutableStateOf<Pair<String,String>?>(null)};val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){result->
   val r=pendingPick;pendingPick=null;if(live&&r!=null&&r.first==s.owner&&r.second==s.docType&&vm.live())vm.chooseImage(result)}
 fun choose(){val b=book?:return;if(b.canReview()&&s.stage=="documents"){pendingPick=b.ownerId to s.docType;picker.launch(b.acceptedMimeTypes.toTypedArray())}}
 fun back(){when{policy!=null->policy=null;f!=null&&orig==null&&!s.absent->onBack?.invoke();f!=null->vm.finish();s.stage=="exact"->vm.enter("history");s.stage=="history"->vm.enter();s.stage!="landing"->vm.back();else->onBack?.invoke()}}
 BackHandler(live&&(s.stage!="landing"||policy!=null||f!=null)){back()}
 PrivateImageWindow(live&&s.image!=null&&s.stage in setOf("documents","review","image"))
 val lang=if(l==ZylodLanguage.Bengali)"bn-BD"else"en"
 val chosenPolicy=book?.policies?.singleOrNull{it.kind==policy&&it.available}
 var startAt by remember(s.stage,s.owner){mutableIntStateOf(0)};var jump by remember(s.stage){mutableStateOf<Int?>(null)}
 LaunchedEffect(s.busy,s.records.size){if(!s.busy)jump?.let{if(s.records.size>it)startAt=it;jump=null}}
 val action=when{chosenPolicy!=null->t("পর্যালোচনায় ফিরুন","Return to review");f!=null->if(orig!=null||s.absent)t("আবেদনে ফিরুন","Return to application")else t("মূল রসিদ দেখুন","Read original receipt")
    !live||book==null->if(s.issue=="login")t("প্রবেশ করুন","Sign in")else if(s.issue=="supplier")t("ড্যাশবোর্ড","Seller dashboard")else t("আবার পড়ুন","Read again")
    s.stage=="fields"->t("পরবর্তী ধাপ","Next step");s.stage=="documents"->if(s.mime==null)t("ব্যক্তিগত ছবি বাছুন","Choose private image")else t("নিবন্ধন পর্যালোচনা","Review application")
    s.stage=="review"->t("পর্যালোচনার জন্য জমা দিন","File for marketplace review");s.stage=="image"->t("ছবি বন্ধ করুন","Close image")
    s.stage in setOf("exact","history")->t("ফিরে যান","Go back");book.canReview()->if(app==null)t("যাচাই শুরু","Start verification")else t("নথি যোগ বা সংশোধন","Add or amend evidence")
    book.accountRole=="buyer"&&book.verifiedPhone==null->t("মোবাইল যাচাই","Verify contact");app?.roleGranted==true->t("বিক্রেতার ড্যাশবোর্ড","Seller dashboard");else->t("আবার পড়ুন","Read again")}
 key(s.stage,policy,s.id){AuthReferenceFrame(t("বিক্রেতা নিবন্ধন","Seller registration"),::back,action,{
    when{chosenPolicy!=null->{seen=seen+chosenPolicy.kind;policy=null};f!=null->if(orig!=null||s.absent)vm.finish()else vm.recover()
      !live||book==null->when(s.issue){"login"->open("login","");"supplier"->open("seller-dashboard","");else->start()}
      s.stage=="fields"->vm.documents();s.stage=="documents"->if(s.mime==null)choose()else vm.preview(lang)
      s.stage=="review"->vm.submit(privateYes,policyYes&&seen.containsAll(applicationPolicies),roleYes)
      s.stage in setOf("exact","history","image")->back();book.canReview()->vm.begin();book.accountRole=="buyer"&&book.verifiedPhone==null->open("phone-verification","");app?.roleGranted==true->open("seller-dashboard","");else->start()}
 },busy=s.busy,enabled=chosenPolicy!=null||s.stage!="review"||privateYes&&policyYes&&roleYes&&seen.containsAll(applicationPolicies)){
 when{
   f!=null->{Text(if(orig!=null)t("আবেদন জমার মূল রসিদ","Original application receipt")else t("আগের জমা যাচাই","Recover previous filing"),Modifier.testTag("application-original"),style=MaterialTheme.typography.titleLarge)
    if(orig!=null){ProfileFact(t("আবেদন","Application"),orig.applicationId);ProfileFact(t("নথি","Evidence"),documentName(orig.documentType,l));ProfileFact(t("জমার সময়","Filed at"),dates.orderDate(orig.filedAt)?:t("অজানা","Unconfirmed"))
      Text(t("জমার সময় বিক্রেতার ভূমিকা দেওয়া হয়নি। ব্যবসা প্রকাশ হয়নি, ব্যাংক যাচাই বা লেনদেনও হয়নি।","Filing did not grant a supplier role, publish a company, verify a bank, or move funds."))}
    else Text(if(s.absent)t("মূল জমা পাওয়া যায়নি। নতুন পর্যালোচনা ছাড়া কিছু পাঠানো হবে না।","No original filing was found. Nothing will be sent without a new review.")else t("শুধু পুরোনো রসিদ পড়ুন; নথি আবার যায় না।","Read the original receipt; the file is not resubmitted."))}
   !live||book==null->{if(!s.busy)Text(when(s.issue){"login"->t("নিজের হিসাব থেকে বিক্রেতা নিবন্ধন শুরু করতে প্রবেশ করুন।","Sign in to start registration from your own account.");"supplier"->t("এই হিসাবটি ইতিমধ্যে বিক্রেতার।","This account is already a supplier.");"denied"->t("নিজের সক্রিয় ক্রেতা হিসাব প্রয়োজন।","Your own active buyer account is required.");else->t("আবেদনের তথ্য পড়া যায়নি।","The application record could not be read.")},Modifier.testTag("application-gate"))}
   chosenPolicy!=null->{Text(policyName(chosenPolicy.kind,l),Modifier.testTag("application-policy-body"),style=MaterialTheme.typography.titleLarge)
     val primary=if(lang=="bn-BD")chosenPolicy.contentBn else chosenPolicy.contentEn;val fallback=if(lang=="bn-BD")chosenPolicy.contentEn else chosenPolicy.contentBn
     if(primary.isNullOrBlank())Text(t("প্রকাশিত বিকল্প ভাষায় দেখানো হচ্ছে।","Showing the available published language."));Text(primary?.takeIf{it.isNotBlank()}?:fallback.orEmpty());ProfileFact(t("প্রকাশিত সংস্করণ","Published version"),chosenPolicy.version.orEmpty())}
   s.stage=="image"&&s.image!=null->{Text(t("নিজের ব্যক্তিগত নথি","Your private evidence"),Modifier.testTag("application-image"));Image(s.image!!.asImageBitmap(),t("নথির ছবি","Evidence image"),Modifier.fillMaxWidth().heightIn(max=430.dp),contentScale=ContentScale.Fit)}
   s.stage=="fields"->{Text(t("ব্যবসার তথ্য","Business details"),Modifier.testTag("application-fields"),style=MaterialTheme.typography.titleLarge)
      val x=s.fields;AppEntry(x.company,t("প্রতিষ্ঠানের নাম","Company name"),"application-company",160){vm.fields(x.copy(company=it))};AppEntry(x.name,t("মালিকের নাম","Owner name"),"application-owner",120){vm.fields(x.copy(name=it))}
      ProfileFact(t("যাচাইকৃত মোবাইল","Verified mobile"),book.verifiedPhone?.let{masked(it,l)}?:t("নেই","Not available"))
      Text(t("ব্যবসার ধরন","Business type"));applicationTypes.chunked(2).forEach{pair->Row(horizontalArrangement=Arrangement.spacedBy(6.dp)){pair.forEach{k->FilterChip(selected=x.business==k,onClick={vm.fields(x.copy(business=k))},label={Text(businessName(k,l))},modifier=Modifier.testTag("application-business-"+k))}}}
      AppEntry(x.district,t("জেলা","District"),"application-district",100){vm.fields(x.copy(district=it))};AppEntry(x.area,t("এলাকা ও ঠিকানা","Area and address"),"application-area",200){vm.fields(x.copy(area=it))}
      if(s.issue=="fields")Text(t("কোম্পানি, মালিক, জেলা ও এলাকা পূর্ণ করুন।","Enter the company, owner, district and area."))}
   s.stage=="documents"->{Text(t("নথি ও ব্যাংক তথ্য","Documents and bank reference"),Modifier.testTag("application-documents"),style=MaterialTheme.typography.titleLarge)
      if(app==null)ProfileFact(t("প্রথম নথি","First document"),documentName("trade_license",l))else sellerRequiredDocs.forEach{k->FilterChip(selected=s.docType==k,onClick={vm.chooseType(k)},label={Text(documentName(k,l))},modifier=Modifier.testTag("application-doctype-"+k))}
      Text(t("নিজের নথি · একটি JPEG, PNG বা WebP ছবি, সর্বোচ্চ ৫ মিবি।","One privately held JPEG, PNG or WebP evidence image, up to 5 MiB."))
      ProfileFact(t("ব্যাংক রেফারেন্স","Bank reference"),t("ঐচ্ছিক · ব্যাংকের যাচাই নয়","Optional · not verified by a bank"))
      FilterChip(selected=s.fields.bank==null,onClick={vm.chooseBank(null)},label={Text(t("কোনো ব্যাংক রেফারেন্স নয়","No bank reference"))})
      s.banks?.forEachIndexed{i,b->FilterChip(selected=s.fields.bank==b.id,onClick={vm.chooseBank(b.id)},label={Text((b.bankName?:t("সংরক্ষিত ব্যাংক","Saved bank"))+" · "+(b.last4?.let{masked(it,l)}?:t("শেষ অঙ্ক নেই","No suffix")))},modifier=Modifier.testTag("application-bank-"+i))}
      if(s.banks==null)Text(t("ব্যাংকের খাতা এখন পড়া যায়নি। অনুমান করে কোনো নম্বর নেওয়া হবে না।","Bank references could not be read. No bank number is assumed."))
      if(s.mime!=null){Text(s.mime.orEmpty(),Modifier.testTag("application-selected"));s.image?.let{Image(it.asImageBitmap(),t("স্থানীয় নথি","Local document preview"),Modifier.fillMaxWidth().heightIn(max=170.dp),contentScale=ContentScale.Fit)};TextButton(onClick=::choose){Text(t("অন্য ফাইল বাছুন","Choose another file"))}}
      if(s.issue!=null)Text(when(s.issue){"file"->t("একটি সমর্থিত ছবি বাছুন।","Choose one supported image.");"changed"->t("পরিচয়, নথি বা শর্ত বদলেছে। নতুন নথি পাঠানো হয়নি; আবার পর্যালোচনা করুন।","The owner, evidence or terms changed. Nothing new was filed; review again.");else->t("আবেদন পর্যালোচনা করা যায়নি।","Application preview was unavailable.")})}
   s.stage=="review"&&p!=null->{Text(t("নিবন্ধন পর্যালোচনা","Review application"),Modifier.testTag("application-review"),style=MaterialTheme.typography.titleLarge)
      ProfileFact(t("প্রতিষ্ঠান","Company"),p.intent.companyName);ProfileFact(t("মালিক","Owner"),p.intent.ownerName);ProfileFact(t("যাচাইকৃত মোবাইল","Verified mobile"),masked(p.verifiedContact,l))
      ProfileFact(t("ব্যবসা","Business"),businessName(p.intent.businessType,l));ProfileFact(t("ঠিকানা","Address"),p.intent.district+" · "+p.intent.area);ProfileFact(t("নথি","Evidence"),documentName(p.intent.documentType,l)+" · "+l.digits(p.intent.documentBytes.toString())+t(" বাইট"," bytes"))
      p.bankReference?.let{ProfileFact(t("ব্যাংক রেফারেন্স","Bank reference"),(it.bankName?:t("ব্যাংক","Bank"))+" · "+(it.last4?.let{v->masked(v,l)}?:t("অজানা","Unknown")))}
      if(p.priorAcceptedDocumentsWillReopen)Text(t("ব্যবসার গুরুত্বপূর্ণ তথ্য বদলেছে। আগে গৃহীত নথিগুলোও কর্মীদের আবার পর্যালোচনা করতে হবে।","Material business details changed. Staff must review previously accepted documents again."))
      book.policies.forEach{k->AccountRow(policyName(k.kind,l),k.version,"Inventory","application-policy-"+k.kind){policy=k.kind}}
      ExplicitConsent(privateYes,t("অনুমোদিত বাজারকর্মীদের এই ব্যক্তিগত নথি পর্যালোচনার অনুমতি দিচ্ছি।","I consent to private marketplace staff review."),"application-consent-private"){privateYes=it}
      if(seen.containsAll(applicationPolicies))ExplicitConsent(policyYes,t("খোলা প্রকাশিত শর্ত ও নীতির এই সংস্করণগুলো মেনে নিচ্ছি।","I accept these reviewed versions of the published policies."),"application-consent-terms"){policyYes=it}
      ExplicitConsent(roleYes,t("শুধু কর্মীদের অনুমোদনের পরে হিসাবটি বিক্রেতা হবে ও প্রতিষ্ঠানের নাম প্রকাশিত হবে; নথি ও ব্যাংক তথ্য ব্যক্তিগত থাকবে।","Only after staff approval, my account becomes a supplier and the company name is public; documents and banking details remain private."),"application-consent-role"){roleYes=it}
      TextButton(onClick=vm::back){Text(t("বাতিল","Cancel"))}}
   s.stage=="exact"&&doc!=null->{Text(documentName(doc.documentType,l),Modifier.testTag("application-exact"),style=MaterialTheme.typography.titleLarge);ProfileFact(t("পর্যালোচনা","Review"),appState(doc.decision,l));ProfileFact(t("জমা","Filed"),dates.orderDate(doc.filedAt)?:t("অজানা","Unknown"));doc.reason?.let{Text(it)}
      OutlinedButton(onClick=vm::openImage,modifier=Modifier.testTag("application-read-image")){Text(t("নিজের নথি দেখুন","View your evidence"))};if(s.issue!=null)Text(t("ব্যক্তিগত ছবি পাওয়া যায়নি।","Private image unavailable."))}
   s.stage=="history"->{Text(t("আবেদনের নথির ইতিহাস","Application evidence history"),Modifier.testTag("application-history"),style=MaterialTheme.typography.titleLarge)
      if(s.records.isEmpty())Text(t("এখনো কোনো নথি জমা হয়নি।","No evidence has been filed."))
      s.records.drop(startAt).take(20).forEachIndexed{i,rec->AccountRow(documentName(rec.documentType,l),appState(rec.decision,l),"Inventory","application-doc-"+i){vm.enter("history",rec.id)}}
      Row{if(startAt>0)TextButton(onClick={startAt=(startAt-20).coerceAtLeast(0)}){Text(t("আগের","Previous"))};if(startAt+20<s.records.size)TextButton(onClick={startAt+=20}){Text(t("পরের","Next"))}else if(s.next!=null)TextButton(onClick={jump=startAt+20;vm.nextHistory()}){Text(t("আরও দেখুন","More"))}}}
   else->{Text(t("পাইকারি বিক্রেতা হিসেবে যোগ দিন","Join as a wholesale supplier"),Modifier.testTag("application-landing"),style=MaterialTheme.typography.titleLarge)
      if(app==null&&book.canReview()){val x=s.fields
        AppEntry(x.company,t("প্রতিষ্ঠানের নাম","Company name"),"landing-company",160){vm.fields(x.copy(company=it))}
        AppEntry(x.name,t("মালিকের নাম","Owner name"),"landing-owner",120){vm.fields(x.copy(name=it))}
        ProfileFact(t("ব্যবসার ধরন","Business type"),businessName(x.business,l));AccountRow(t("ট্রেড লাইসেন্স","Trade license"),t("ব্যক্তিগত ফাইল · পরবর্তী ধাপ","Private file · next step"),"Inventory","application-landing-file"){vm.begin()}
        AppEntry(x.district,t("জেলা","District"),"landing-district",100){vm.fields(x.copy(district=it))};AppEntry(x.area,t("ঠিকানা","Address"),"landing-area",200){vm.fields(x.copy(area=it))}
      }
      if(app!=null){ProfileFact(t("প্রতিষ্ঠান","Company"),app.companyName);ProfileFact(t("আবেদনের অবস্থা","Application status"),appState(app.state,l));app.decisionReason?.let{Text(it)}}
      ProfileFact(t("যাচাইকৃত মোবাইল","Verified mobile"),book.verifiedPhone?.let{masked(it,l)}?:t("নথিভুক্ত নেই","Not recorded"))
      Text(t("প্রতিষ্ঠানের নাম ও মালিক, ব্যবসার ধরন, ঠিকানা এবং ব্যক্তিগত নথি লাগবে। জমা দিলেই বিক্রেতার ভূমিকা বা ব্যাংকে অর্থপ্রাপ্তি নিশ্চিত হয় না।","Provide your company, owner, business type, address and private evidence. Filing does not grant a seller role or confirm bank settlement."))
      if(!book.privateStorageAvailable)Text(t("ব্যক্তিগত সংরক্ষণ চালু নেই; কোনো ফাইল নেওয়া হবে না।","Private storage is unavailable; no file will be collected."))
      if(book.policies.any{!it.available})Text(t("প্রকাশিত প্রয়োজনীয় শর্ত অনুপলব্ধ। আবেদন জমা বন্ধ।","Required published policies are unavailable. Applications are closed."))
      AccountRow(t("আবেদনের নথি","Application history"),null,"Inventory","application-open-history"){vm.enter("history")};if(s.last)TextButton(onClick={vm.recover(true)}){Text(t("আগের মূল রসিদ","Previous original receipt"))}}
 }
 }}
}
