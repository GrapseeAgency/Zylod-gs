package com.zylod.wholesale.ui.finance

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.SharedPreferences
import android.graphics.BitmapFactory
import android.view.WindowManager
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
import com.zylod.wholesale.BuildConfig
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.reviews.prepareReviewPhoto
import com.zylod.wholesale.ui.theme.*
import kotlinx.coroutines.*

private fun proofHost(c:Context):Activity?=when(c){is Activity->c;is ContextWrapper->proofHost(c.baseContext);else->null}
@Composable internal fun AttemptProofScreen(a:PaymentAttempt,onBack:()->Unit){
 val local=LocalContext.current;val ctx=local.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val labels=remember(l){StatementLabels(l==ZylodLanguage.Bengali)};val scope=rememberCoroutineScope()
 val vm:AttemptProofViewModel=viewModel(key="owner-proof-"+a.id+"-"+a.orderId){AttemptProofViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm,a.id,a.orderId){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token" || k=="native_base_url")vm.enter(a.id,a.orderId)}
    auth.registerOnSharedPreferenceChangeListener(listener);cfg.registerOnSharedPreferenceChangeListener(listener);vm.enter(a.id,a.orderId)
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(listener);cfg.unregisterOnSharedPreferenceChangeListener(listener);vm.leave()}}
 DisposableEffect(local){
    val window=proofHost(local)?.window;val flag=WindowManager.LayoutParams.FLAG_SECURE
    val syntheticCapture=BuildConfig.DEBUG && BuildConfig.SERVER_ENDPOINTS.size==1 && BuildConfig.SERVER_ENDPOINTS.first()=="http://10.0.2.2:3000"
    val changed=!syntheticCapture && window!=null && (window.attributes.flags and flag)==0
    if(changed)window?.addFlags(flag);onDispose{if(changed)window?.clearFlags(flag)}
 }
 val owner=s.owner?.takeIf{vm.live()};val v=s.view?.takeIf{it.ownerId==owner};val original=s.receipt?.takeIf{owner!=null}
 val pending=s.pending?.takeIf{it.owner==owner}
 var showCurrent by remember(owner,a.id){mutableStateOf(false)}
 // Another device can file on this same attempt. Its record is not this device's missing original.
 val shown=original ?: v?.proof?.takeIf{pending==null || showCurrent};val editable=v?.canFile==true && shown==null && (pending==null || s.absent&&!s.refused)
 var note by remember(owner,a.id){mutableStateOf("")};var bytes by remember(owner,a.id){mutableStateOf<ByteArray?>(null)}
 var editing by remember(owner,a.id){mutableStateOf(false)};var reviewing by remember(owner,a.id){mutableStateOf(false)};var checked by remember(owner,a.id){mutableStateOf(false)}
 var pickFor by remember(owner,a.id){mutableStateOf<ProofView?>(null)};var preparing by remember(owner,a.id){mutableStateOf(false)}
 var localIssue by remember(owner,a.id){mutableStateOf("")}
 LaunchedEffect(pending?.key){if(pending!=null){editing=false;reviewing=false;checked=false}}
 LaunchedEffect(shown?.id){if(shown!=null){note="";bytes=null;checked=false;reviewing=false;editing=false}}
 val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
    val captured=pickFor;pickFor=null
    if(uri==null){localIssue="cancel"}else if(captured!=null && vm.accepts(captured)){preparing=true;scope.launch{
       try{val clean=prepareReviewPhoto(ctx,uri,proofImageLimit,16_000_000L,false);require(clean.size<=proofImageLimit)
          if(vm.accepts(captured)){bytes=clean;checked=false;localIssue=""}else clean.fill(0)
       }catch(e:CancellationException){throw e}catch(_:Exception){if(vm.accepts(captured))localIssue="file"}finally{preparing=false}
    }}
 }
 val raw=remember(v,note,bytes){if(v!=null)ProofDraft.from(v,note,bytes,true) else null}
 fun back(){when{vm.live() && s.privateImage!=null->vm.hideImage();showCurrent->{showCurrent=false};reviewing->{reviewing=false;checked=false};editing->{editing=false;reviewing=false;checked=false};else->onBack()}}
 BackHandler{back()}
 fun primary(){when{
    shown!=null->back();s.refused->vm.fresh();pending!=null && !editing->vm.recover()
    reviewing->{if(checked && raw!=null)vm.submit(raw)}
    editing && raw!=null->{reviewing=true;checked=false}
    editable->{editing=true;localIssue=""}
    v==null->vm.enter(a.id,a.orderId)
    else->back()
 }}
 val label=when{shown!=null->t("ফিরে যান","Go back");s.refused->t("পরিবর্তিত রেকর্ড আবার পড়ুন","Read the changed record")
    pending!=null&&!editing->t("মূল রসিদ পড়ুন","Read original receipt");reviewing->t("ব্যক্তিগত প্রমাণ দাখিল করুন","File private evidence")
    editing->t("পর্যালোচনা করুন","Review");editable->t("প্রমাণ যোগ করুন","Add evidence");v==null->t("আবার পড়ুন","Read again");else->t("ফিরে যান","Go back")}
 AuthReferenceFrame(t("পেমেন্ট প্রমাণ","Payment evidence"),::back,label,::primary,busy=s.busy||preparing,
    enabled=when{reviewing->checked && raw!=null;editing->raw!=null;else->true}){
    Text(t("পেমেন্ট প্রমাণ","Payment evidence"),Modifier.testTag("attempt-proof"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
    when{
       owner==null->Text(if(s.problem=="login")t("নিজের প্রমাণ দেখতে প্রবেশ করুন।","Sign in to read your evidence.") else t("অ্যাকাউন্ট ও রেকর্ড যাচাই হচ্ছে।","Checking the account and record."))
       shown!=null->{Text(t("দাখিলকৃত ব্যক্তিগত প্রমাণ","Filed private evidence"),Modifier.testTag("attempt-proof-filed"),fontWeight=FontWeight.Bold)
          EvidenceCard{EvidenceFact(t("প্রমাণের রসিদ","Evidence receipt"),shown.id);EvidenceFact(t("মূল পেমেন্ট রেফারেন্স","Original reference"),shown.reference)
             EvidenceFact(t("পরিমাণ","Amount"),labels.ledgerMoney(shown.amount,shown.currency));EvidenceFact(t("দাখিলের সময় (ঢাকা)","Filed (Dhaka)"),labels.orderDate(shown.filedAt)?:t("নথিভুক্ত নেই","Not recorded"))}
          shown.note?.let{Text(t("দাখিলকৃত নোট","Filed note"),fontWeight=FontWeight.Bold);Text(it)}
          val img=s.privateImage?.takeIf{vm.live()}
          if(img!=null){val bmp=remember(img){BitmapFactory.decodeByteArray(img,0,img.size)?.asImageBitmap()}
             if(bmp!=null)Image(bmp,t("নিজের দাখিলকৃত ব্যক্তিগত ছবি","Your filed private image"),Modifier.fillMaxWidth().heightIn(max=430.dp).testTag("attempt-proof-image"),contentScale=ContentScale.Fit)
             TextButton(onClick=vm::hideImage){Text(t("ছবি লুকান","Hide image"))}
          }else shown.image?.let{OutlinedButton(onClick=vm::image,modifier=Modifier.testTag("attempt-view-image")){Text(t("ব্যক্তিগত ছবি দেখুন","View private image"))}}
          Text(t("এটি প্রমাণ গ্রহণের রসিদ। পেমেন্টের অবস্থা বদলায়নি, চার্জ বা নিষ্পত্তি নিশ্চিত হয়নি।","This acknowledges the evidence. It did not change payment status, initiate a charge or confirm settlement."))}
       pending!=null&&!editing->{Text(t("মূল দাখিলের ফল যাচাই করুন","Check the original filing"),Modifier.testTag("attempt-proof-recovery"))
          Text(t("এই যাচাই শুধু মূল রসিদ পড়ে। আলাদা প্রমাণ বা পেমেন্ট তৈরি করে না।","The lookup reads only the original receipt. It does not file another proof or payment."))
          if(original==null && v?.proof!=null)OutlinedButton(onClick={showCurrent=true}){Text(t("এই পেমেন্টের বর্তমান প্রমাণ দেখুন (মূল রসিদ নয়)","View current evidence (not the original receipt)"))}
          if(editable)OutlinedButton(onClick={editing=true;reviewing=false;checked=false}){Text(t("একই নোট ও ছবি দিয়ে পুনঃপর্যালোচনা","Review the same note and image again"))}}
       reviewing && v!=null->{Text(t("দাখিলের আগে পর্যালোচনা","Review before filing"),Modifier.testTag("attempt-proof-review"),fontWeight=FontWeight.Bold)
          EvidenceCard{EvidenceFact(t("অর্ডার","Order"),v.orderNumber);EvidenceFact(t("পেমেন্ট আইডি","Attempt"),v.attemptId);EvidenceFact(t("মূল রেফারেন্স","Original reference"),v.reference.orEmpty())
             EvidenceFact(t("পরিমাণ","Amount"),labels.ledgerMoney(v.amount,v.currency));EvidenceFact(t("ছবি","Image"),if(bytes!=null)t("একটি ব্যক্তিগত ছবি","One private image") else t("নেই","None"))}
          if(note.isNotBlank())Text(note.trim())
          bytes?.let{img->val bm=remember(img){BitmapFactory.decodeByteArray(img,0,img.size)?.asImageBitmap()};if(bm!=null)Image(bm,t("দাখিলের আগে ছবির পর্যালোচনা","Image being reviewed"),Modifier.fillMaxWidth().heightIn(max=250.dp),contentScale=ContentScale.Fit)}
          Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Checkbox(checked,{checked=it},Modifier.testTag("attempt-proof-affirm"));Text(t("আমি বুঝেছি: শুধু আমি ও মার্কেটপ্লেসের পেমেন্ট পর্যালোচকরা এই নোট ও ছবি দেখতে পারবেন।","I understand that only I and marketplace payment reviewers can see this note and image."))}}
       editing && editable->{Text(t("নোট বা ছবি দিন","Add a note or image"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("attempt-proof-edit"))
          OutlinedTextField(note,{if(it.length<=600){note=it;checked=false}},label={Text(t("ব্যক্তিগত নোট (ঐচ্ছিক)","Private note (optional)"))},
             modifier=Modifier.fillMaxWidth().testTag("attempt-proof-note"),minLines=2,maxLines=5)
          Text(l.digits(note.length.toString())+" / "+l.digits("600"));OutlinedButton(onClick={if(v!=null && vm.accepts(v)){pickFor=v;picker.launch(arrayOf("image/png","image/jpeg"))}},
             modifier=Modifier.testTag("attempt-proof-pick")){Text(if(bytes==null)t("ব্যক্তিগত ছবি বাছুন","Choose private image") else t("ছবি বদলান","Replace image"))}
          if(bytes!=null)TextButton(onClick={bytes=null;checked=false}){Text(t("বাছাই করা ছবি সরান","Remove selected image"))}
          Text(t("সর্বোচ্চ ২ মিবি, ১৬ মেগাপিক্সেল; JPEG বা PNG। নাম ও অবস্থানের মেটাডেটা পাঠানো হয় না। পিন, পাসওয়ার্ড বা গোপন নম্বর দেবেন না।","JPEG or PNG, at most 2 MiB and 16 megapixels. Filename and location metadata are not sent. Do not include PINs, passwords or secret numbers."))}
       v!=null->{EvidenceCard{EvidenceFact(t("পেমেন্ট আইডি","Attempt"),v.attemptId);EvidenceFact(t("রিপোর্টের রেফারেন্স","Reported reference"),v.reference?:t("নথিভুক্ত নেই","Not recorded"))
          EvidenceFact(t("দাখিলের সময় (ঢাকা)","Reported (Dhaka)"),labels.orderDate(a.submittedAt)?:t("নথিভুক্ত নেই","Not recorded"))}
          Text(if(v.canFile)t("এই অপেক্ষমাণ ম্যানুয়াল পেমেন্টে নোট বা ছবি দাখিল করতে পারেন। এটি নতুন পেমেন্ট নয়।","You can add a note or image to this exact pending manual report. This is not a new payment.")
             else t("এই রেকর্ডে নতুন প্রমাণ গ্রহণ করা যাচ্ছে না। আরেকটি পেমেন্ট তৈরি করবেন না।","New evidence is not available for this record. Do not create another payment."))}
    }
    when(localIssue){"file"->Text(t("ছবিটি গ্রহণ করা যায়নি। অনুমোদিত আকার ও ধরন বেছে নিন।","Image unavailable. Choose a supported image and size."));"cancel"->Text(t("ছবি বাছাই বাতিল হয়েছে।","Image selection cancelled."))}
    when(s.problem){"storage","different"->Text(t("মূল প্রমাণের তথ্য মেলেনি বা নিরাপদে রাখা যায়নি। কিছু পাঠানো হয়নি।","Original proof details did not match or could not be retained. Nothing was sent."))
       "unknown"->Text(t("দাখিল অনিশ্চিত; মূল রসিদ পড়ুন।","Filing is uncertain; check the original receipt."));"refused"->Text(t("এই পর্যালোচনায় দাখিল নেওয়া হয়নি। বর্তমান রেকর্ড আবার পড়ুন।","This filing was refused. Read the current record again."))
       "image"->Text(t("নিজের ব্যক্তিগত ছবি পড়া যায়নি।","Could not read your private image."));"read"->Text(t("এই পেমেন্টের প্রমাণ পড়া যায়নি।","Could not read evidence for this attempt."))}
 }
}
