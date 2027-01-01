package com.zylod.wholesale.ui.seller

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.SharedPreferences
import android.net.Uri
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.Alignment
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

internal fun documentName(kind:String,l:ZylodLanguage)=when(kind){
 "trade_license"->l.choose("ট্রেড লাইসেন্স","Trade license");"tin_certificate"->l.choose("টিআইএন সনদ","TIN certificate")
 "nid_front"->l.choose("জাতীয় পরিচয়পত্রের সামনের অংশ","National ID front");"nid_back"->l.choose("জাতীয় পরিচয়পত্রের পেছনের অংশ","National ID back")
 "bank_statement"->l.choose("ব্যাংক স্টেটমেন্ট","Bank statement");"utility_bill"->l.choose("ইউটিলিটি বিল","Utility bill");else->l.choose("অন্য নথি","Other document")}
internal fun verificationStatus(value:String?,l:ZylodLanguage)=when(value){"approved"->l.choose("বাজারে অনুমোদিত","Marketplace approved");"verified"->l.choose("বাজারের পর্যালোচনায় গৃহীত","Accepted in marketplace review")
 "pending"->l.choose("পর্যালোচনার অপেক্ষায়","Pending review");"under_review"->l.choose("পর্যালোচনাধীন","Under marketplace review");"rejected"->l.choose("পর্যালোচনায় গৃহীত হয়নি","Not accepted in review");null->l.choose("নথিভুক্ত নেই","Not recorded");else->l.choose("অন্য নথিভুক্ত অবস্থা","Other recorded status")}
/** Timeline markers describe this platform's recorded evidence, never a government, bank or identity check. */
@Composable private fun EvidenceTimelineRow(title:String,detail:String,mark:String,last:Boolean,tag:String,go:()->Unit){
 val c=when(mark){"accepted"->MaterialTheme.colorScheme.tertiary;"rejected"->MaterialTheme.colorScheme.error;"pending"->MaterialTheme.colorScheme.primary;else->MaterialTheme.colorScheme.onSurfaceVariant}
 Row(Modifier.fillMaxWidth().heightIn(min=54.dp).clickable(onClick=go).testTag(tag),horizontalArrangement=Arrangement.spacedBy(10.dp)){
    Column(Modifier.width(28.dp),horizontalAlignment=Alignment.CenterHorizontally){Box(Modifier.size(25.dp).background(c.copy(alpha=.10f),CircleShape),contentAlignment=Alignment.Center){
      Text(when(mark){"accepted"->"✓";"rejected"->"×";"pending"->"◷";else->"○"},color=c,fontWeight=FontWeight.Bold)}
      if(!last)Spacer(Modifier.width(1.dp).height(27.dp).background(MaterialTheme.colorScheme.outlineVariant))}
    Column(Modifier.weight(1f).padding(bottom=5.dp)){Text(title,fontWeight=FontWeight.SemiBold);Text(detail,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)}
 }
}
private fun marketMark(status:String?)=when(status){"approved","verified"->"accepted";"rejected"->"rejected";"pending","under_review"->"pending";else->"unknown"}
@Composable internal fun PrivateImageWindow(active:Boolean){
 val ctx=LocalContext.current;DisposableEffect(ctx,active){var c:Context?=ctx;while(c is ContextWrapper&&c !is Activity){val next=c.baseContext;if(next===c)break;c=next}
 val w=(c as? Activity)?.window;val already=((w?.attributes?.flags?:0) and WindowManager.LayoutParams.FLAG_SECURE)!=0
 if(active&&!already)w?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
 onDispose{if(active&&!already)w?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)}}
}
@Composable internal fun SellerEvidenceScreen(page:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val dates=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val uri=remember(query){query.removePrefix("?").let{r->Uri.parse("https://docs.invalid/"+if(r.isEmpty())""else"?"+r)}}
 val initial=uri.getQueryParameter("view")?:when(page){"seller-verification-upload"->"upload";"supplier-verification-status","seller-verification-status"->"archive";else->"overview"}
 val valid=uri.queryParameterNames.all{it in setOf("view","type","id","documentId")&&uri.getQueryParameters(it).size==1}&&!(uri.getQueryParameter("id")!=null&&uri.getQueryParameter("documentId")!=null)
 var mode by remember(page,query){mutableStateOf(if(valid)initial else "invalid")};var type by remember(page,query){mutableStateOf(uri.getQueryParameter("type"))};var id by remember(page,query){mutableStateOf(uri.getQueryParameter("id")?:uri.getQueryParameter("documentId"))}
 val vm:SellerVerificationViewModel=viewModel(key="owner-marketplace-verification-"+page){SellerVerificationViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 fun show(v:String,k:String?=null,item:String?=null){type=k;id=item;mode=v}
 fun start(){vm.enter(mode,type,id)}
 DisposableEffect(mode,type,id){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,key->if(key in setOf("auth_token","native_base_url"))start()}
    auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);start();onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 val live=vm.live()&&s.owner!=null;val v=s.register.takeIf{live};val d=s.rows.singleOrNull()?.takeIf{live&&it.id==id};val f=s.pending?.takeIf{live};val original=s.original?.takeIf{f?.let(it::matches)==true}
 val basis=v?.reviews?.singleOrNull()?.takeIf{it.documentType==type};var consent by remember(s.owner,type,s.bytes,s.stage){mutableStateOf(false)}
 var asked by remember{mutableStateOf<Pair<String,String>?>(null)};val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){result->
    val bind=asked;asked=null;if(live&&bind!=null&&s.owner==bind.first&&s.type==bind.second&&vm.live())vm.pick(result)}
 fun chooseFile(){val current=v?:return;val kind=type?:return;if(current.privateStorageAvailable){asked=current.ownerId to kind;picker.launch(current.acceptedMimeTypes.toTypedArray())}}
 fun back(){when{f!=null&&original==null&&!s.absent->onBack?.invoke();f!=null->{vm.finish();show("overview")};s.stage=="image"->vm.closeFile();s.stage=="review"->vm.cancelReview();id!=null->show("archive",type);type!=null&&mode=="upload"->show("upload");mode!="overview"->show("overview");else->onBack?.invoke()}}
 BackHandler(live&&(mode!="overview"||f!=null||s.stage=="image")){back()}
 PrivateImageWindow(live&&s.image!=null&&s.stage in setOf("select","review","image"))
 var startAt by remember(mode,type,id,s.owner){mutableIntStateOf(0)};var jump by remember(mode,type,id){mutableStateOf<Int?>(null)}
 LaunchedEffect(s.busy,s.rows.size){if(!s.busy)jump?.let{if(s.rows.size>it)startAt=it;jump=null}}
 val action=when{f!=null->if(original!=null||s.absent)t("যাচাই খাতায় ফিরুন","Return to verification")else t("মূল রসিদ দেখুন","Read original receipt")
    !live||v==null->if(s.error=="login")t("প্রবেশ করুন","Sign in")else t("আবার পড়ুন","Read again")
    s.stage=="review"->t("ব্যক্তিগত নথি জমা দিন","File private document");s.stage=="image"->t("ছবি বন্ধ করুন","Close image")
    mode=="upload"&&type!=null&&v.privateStorageAvailable->if(s.mime==null)t("ফাইল বাছুন","Choose file")else t("জমার আগে পর্যালোচনা","Review before filing")
    mode=="overview"->t("নথি জমা","Submit evidence");else->t("ফিরে যান","Go back")}
 key(mode,type,id,s.stage){AuthReferenceFrame(t("বিক্রেতা যাচাই","Seller verification"),::back,action,{
   when{f!=null->if(original!=null||s.absent){vm.finish();show("overview")}else vm.recover();!live||v==null->if(s.error=="login")open("login","")else start()
     s.stage=="review"->vm.submit(consent);s.stage=="image"->vm.closeFile();mode=="upload"&&type!=null&&v.privateStorageAvailable->if(s.mime==null)chooseFile()else vm.review();mode=="overview"->show("upload");else->back()}
 },busy=s.busy,enabled=s.stage!="review"||consent){
    when{
     f!=null->{Text(if(original!=null)t("নথি জমার মূল রসিদ","Original filing receipt")else t("আগের জমা যাচাই","Check original filing"),Modifier.testTag("evidence-original"),style=MaterialTheme.typography.titleLarge)
       if(original!=null){ProfileFact(documentName(original.documentType,l),verificationStatus(original.statusAtFiling,l));ProfileFact(t("জমা দেওয়ার সময়","Filed at"),dates.orderDate(original.filedAt)?:t("অজানা","Unconfirmed"))
       ProfileFact(t("জমার পরে ব্যবসার অবস্থা","Business status after filing"),verificationStatus(original.verificationAfter,l));Text(t("আগের নথি রাখা হয়েছে। এটি কোনো সরকারি বা ব্যাংকের যাচাই নয়।","Previous evidence remains. This is not an issuer or bank verification."))}
       else Text(if(s.absent)t("এই মূল জমা পাওয়া যায়নি। ফাইল আবার নিজে বেছে এবং পর্যালোচনা না করা পর্যন্ত কিছু জমা হবে না।","No original filing was found. Nothing is sent without a new selection and review.")else t("শুধু পুরোনো রসিদ পড়া হচ্ছে। নথি আবার পাঠানো হয় না।","Only the original receipt is read; no document is resent."))}
     !live||v==null->{if(!s.busy)Text(when(s.error){"login"->t("নিজের ব্যবসার যাচাই দেখতে প্রবেশ করুন।","Sign in to view your company's verification.");"role"->t("নিজের নিবন্ধিত বিক্রেতা প্রোফাইল প্রয়োজন।","Your own registered supplier profile is required.");"missing","scope"->t("নির্দিষ্ট নথি পাওয়া যায়নি।","The selected evidence was not found.");else->t("বাজারের যাচাই তথ্য পড়া যায়নি।","Marketplace verification could not be read.")},Modifier.testTag("evidence-gate"))}
     s.stage=="image"&&s.image!=null->{Text(documentName(d?.documentType.orEmpty(),l),Modifier.testTag("evidence-private-image"));Image(s.image!!.asImageBitmap(),t("নিজের ব্যক্তিগত নথি","Your private evidence"),Modifier.fillMaxWidth().heightIn(max=450.dp),contentScale=ContentScale.Fit)}
     s.stage=="review"&&basis!=null->{Text(t("জমার আগে পর্যালোচনা","Review before filing"),Modifier.testTag("evidence-review"),style=MaterialTheme.typography.titleLarge);ProfileFact(t("প্রতিষ্ঠান","Business"),v.companyName)
       ProfileFact(t("নথির ধরন","Document type"),documentName(basis.documentType,l));ProfileFact(t("ফাইল","File"),s.mime.orEmpty()+" · "+l.digits(s.bytes.toString())+t(" বাইট"," bytes"))
       Text(if(basis.willReopenMarketplaceReview)t("নতুন নথি জমা দিলে বর্তমান বাজার অনুমোদন আবার পর্যালোচনায় যাবে। আগের নথিগুলো থাকবে।","Filing new evidence reopens your marketplace approval for review. Previous evidence is retained.")else t("এটি বাজারের পর্যালোচনার জন্য। আগের নথি বদলে বা মুছে ফেলা হবে না।","This is for marketplace review. Prior evidence is not removed or overwritten."))
       Row{Checkbox(checked=consent,onCheckedChange={consent=it},modifier=Modifier.testTag("evidence-consent"));Text(t("আমি এই নথি ব্যক্তিগতভাবে অনুমোদিত বাজার পর্যালোচকদের কাছে জমা দিতে সম্মত।","I agree to file this evidence privately with authorized marketplace reviewers."),Modifier.padding(6.dp))}
       TextButton(onClick=vm::cancelReview){Text(t("বাতিল","Cancel"))}}
     d!=null->{Text(documentName(d.documentType,l),Modifier.testTag("evidence-detail"),style=MaterialTheme.typography.titleLarge);ProfileFact(t("নথির অবস্থা","Document status"),verificationStatus(d.status,l))
       ProfileFact(t("জমার সময়","Submitted"),dates.orderDate(d.uploadedAt)?:t("অজানা","Unknown"));d.reviewedAt?.let{ProfileFact(t("পর্যালোচনার সময়","Reviewed"),dates.orderDate(it)?:t("অজানা","Unknown"))};d.rejectionReason?.takeIf{it.isNotBlank()}?.let{ProfileFact(t("সংশোধনের কারণ","Reason to correct"),it)}
       if(d.privateFileRoute!=null)OutlinedButton(onClick=vm::openFile,modifier=Modifier.testTag("evidence-view-file")){Text(t("নিজের ব্যক্তিগত ছবি দেখুন","View private image"))}
       if(s.error=="file")Text(t("এই নথির ব্যক্তিগত ছবি এখন পাওয়া যায়নি।","The private image is unavailable."))}
     mode=="badge"->{Text(t("বাজারের অনুমোদন","Marketplace approval"),Modifier.testTag("evidence-badge"),style=MaterialTheme.typography.titleLarge)
       ProfileFact(t("অনুমোদন","Approval"),verificationStatus(v.verificationStatus,l));v.approvedAt?.let{ProfileFact(t("নথিভুক্ত তারিখ","Recorded on"),dates.orderDate(it)?:t("অজানা","Unconfirmed"))}
       Text(t("কোনো সরকারি যাচাই, গোল্ড স্তর বা মেয়াদের তারিখ নথিভুক্ত নেই।","No issuer verification, Gold tier or expiry date is recorded."))}
     mode=="upload"->{Text(t("যাচাই নথি আপলোড","Upload verification evidence"),Modifier.testTag("evidence-upload"),style=MaterialTheme.typography.titleLarge)
       if(type==null){(v.requiredTypes+v.optionalTypes).forEach{k->AccountRow(documentName(k,l),if(k in v.requiredTypes)t("প্রয়োজনীয়","Required")else t("ঐচ্ছিক","Optional"),"Inventory","evidence-type-"+k){show("upload",k)}}}
       else{ProfileFact(t("নথির ধরন","Document type"),documentName(type.orEmpty(),l));Text(t("ব্যক্তিগত JPEG, PNG বা WebP ছবি · সর্বোচ্চ ৫ মিবি।","Private JPEG, PNG or WebP image · up to 5 MiB."))
         if(!v.privateStorageAvailable)Text(t("ব্যক্তিগত সংরক্ষণ এখন অনুপলব্ধ। কোনো ফাইল নেওয়া হবে না।","Private storage is unavailable. No image will be collected."))
         if(s.mime!=null){Text(t("নিজের নির্বাচিত নথি","Your selected evidence"),Modifier.testTag("evidence-selected"));s.image?.let{Image(it.asImageBitmap(),t("স্থানীয় ছবি","Local preview"),Modifier.fillMaxWidth().heightIn(max=210.dp),contentScale=ContentScale.Fit)};TextButton(onClick=::chooseFile){Text(t("অন্য ফাইল বাছুন","Choose another file"))}}
         s.error?.let{Text(if(it=="format")t("সমর্থিত একটিমাত্র ছবি বাছুন; ফাইল বড় বা অজানা হতে পারে।","Choose one supported image; the file may be oversized or unknown.")else t("তথ্য বদলেছে বা পড়া যায়নি। আবার যাচাই করুন।","Information changed or was unavailable. Check again."));TextButton(onClick=::start){Text(t("আবার যাচাই","Check again"))}}}}
     mode=="archive"->{Text(t("যাচাই অবস্থার বিস্তারিত","Verification evidence history"),Modifier.testTag("evidence-archive"),style=MaterialTheme.typography.titleLarge)
       ProfileFact(t("মোট রেকর্ড","Matching records"),l.digits(v.totalMatching.toString()));if(s.rows.isEmpty())Text(t("এই ধরনে নথি নেই।","No evidence of this type."))
       s.rows.drop(startAt).take(20).forEachIndexed{i,row->AccountRow(documentName(row.documentType,l),verificationStatus(row.status,l)+" · "+(dates.orderDate(row.uploadedAt)?:t("অজানা","Unknown")),"Inventory","evidence-row-"+i){show("archive",type,row.id)}}
       Row{if(startAt>0)TextButton(onClick={startAt=(startAt-20).coerceAtLeast(0)}){Text(t("আগের","Previous"))};if(startAt+20<s.rows.size)TextButton(onClick={startAt+=20},modifier=Modifier.testTag("evidence-next")){Text(t("পরের","Next"))}else if(s.next!=null)TextButton(onClick={jump=startAt+20;vm.next()},modifier=Modifier.testTag("evidence-next")){Text(t("আরও দেখুন","More records"))}}}
     else->{
       OutlinedCard(Modifier.fillMaxWidth().testTag("evidence-overview")){Column(Modifier.padding(12.dp)){
         Text(t("আপনার প্রতিষ্ঠানের যাচাইকরণ","Your company's verification"),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
         Text(v.companyName+" · "+verificationStatus(v.verificationStatus,l),style=MaterialTheme.typography.bodySmall)}}
       fun caption(b:DocBasis)=when(b.currentEvidence){"not_recorded"->t("জমা নেই","No evidence");"ambiguous_latest"->t("একই সময়ের একাধিক নথি · সর্বশেষ অনিশ্চিত","Tied records · latest unknown");else->verificationStatus(b.latest?.status,l)}
       val sequence=listOf("nid_front","trade_license","bank_statement")
       Column(Modifier.fillMaxWidth().testTag("evidence-timeline")){
         sequence.forEach{typeId->val b=v.reviews.singleOrNull{it.documentType==typeId}
          if(b!=null)EvidenceTimelineRow(when(typeId){"nid_front"->t("পরিচয়পত্র","Identity document");"bank_statement"->t("ব্যাংক তথ্য","Bank evidence");else->documentName(typeId,l)},caption(b),if(b.currentEvidence=="latest_record")marketMark(b.latest?.status)else"unknown",false,"evidence-history-"+typeId){show("archive",typeId)}}
         EvidenceTimelineRow(t("বাজারের চূড়ান্ত পর্যালোচনা","Marketplace decision"),verificationStatus(v.verificationStatus,l),marketMark(v.verificationStatus),true,"evidence-open-badge"){show("badge")}
       }
       v.reviews.filter{it.documentType !in sequence}.forEach{b->AccountRow(documentName(b.documentType,l),caption(b),"Inventory","evidence-history-"+b.documentType){show("archive",b.documentType)}}
       AccountRow(t("সব নথি","All evidence"),l.digits(v.totalMatching.toString()),"Inventory","evidence-open-archive"){show("archive")}
;if(s.previous)TextButton(onClick={vm.recover(true)}){Text(t("আগের মূল রসিদ","Previous original receipt"))}}
    }
 }}
}
