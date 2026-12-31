package com.zylod.wholesale.ui.account
import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*

@Composable internal fun TaxCertificateScreen(onBack:()->Unit,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:TaxCertificateViewModel=viewModel(key="private-tax-image-100"){TaxCertificateViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){val prefs=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val o=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
  prefs.registerOnSharedPreferenceChangeListener(o);cfg.registerOnSharedPreferenceChangeListener(o);vm.load();onDispose{prefs.unregisterOnSharedPreferenceChangeListener(o);cfg.unregisterOnSharedPreferenceChangeListener(o);vm.close()}}
 val v=s.view?.takeIf{vm.active()};val f=s.pending?.takeIf{vm.active()};val ack=s.receipt?.takeIf{vm.active()};var requestedOwner by rememberSaveable{mutableStateOf<String?>(null)}
 var consent by remember(v?.ownerId,s.mime,s.size){mutableStateOf(false)};var review by remember(v?.ownerId){mutableStateOf<TaxBasis?>(null)}
 val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->val owner=requestedOwner;requestedOwner=null;if(owner!=null)vm.picked(uri,owner)}
 fun select(){if(v!=null&&v.available){requestedOwner=v.ownerId;review=null;consent=false;runCatching{picker.launch(taxImageTypes.toTypedArray())}.onFailure{requestedOwner=null}}}
 fun back(){if(review!=null&&f==null){review=null;consent=false}else onBack()};BackHandler{back()}
 val a=when{s.busy->t("যাচাই চলছে","Checking");s.guest->t("প্রবেশ করুন","Sign in");ack!=null->t("নথির তালিকায় ফিরুন","Back to document records");f!=null->t("ফাইল ছাড়া মূল রসিদ যাচাই","Read original without file");v==null||s.issue=="review_again"->t("বর্তমান শর্ত আবার পড়ুন","Reload current terms");!v.available->t("ফিরে যান","Back");s.mime==null->t("সনদের ছবি বাছুন","Choose certificate image");review==null->t("জমার আগে পর্যালোচনা","Review before filing");else->t("ব্যক্তিগত নথি জমা দিন","File private evidence")}
 AuthReferenceFrame(t("টিআইএন সনদ জমা","File a TIN certificate"),{back()},a,{
  when{s.guest->openPage("login","");ack!=null->{vm.done();onBack()};f!=null->vm.recover();v==null||s.issue=="review_again"->vm.load();!v.available->onBack();s.mime==null->select();review==null->{review=v.expected;consent=false};consent->{review?.let(vm::submit)}}
 },enabled=!s.busy&&(f!=null||review==null||consent),busy=s.busy){
  when{
   s.busy->Text(t("ব্যক্তিগত জমার অবস্থা পড়া হচ্ছে…","Checking private filing status…"))
   s.guest->Text(t("নিজের প্রতিষ্ঠানের সনদের জন্য প্রবেশ করুন।","Sign in for your own business certificate."))
   ack!=null->{Text(t("মূল সনদ জমার রসিদ","Original certificate filing receipt"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("tax-cert-original"));ProfileCard{ProfileFact(t("রেফারেন্স","Reference"),ack.documentId);ProfileFact(t("জমার সময়ের অবস্থা","Status at filing"),t("পর্যালোচনা অপেক্ষমাণ","Pending review"));ProfileFact(t("আসল রসিদ","Original receipt"),ack.id);ProfileFact(t("পরিবর্তনের পরে","Supplier status at filing"),taxRecordState(ack.verificationAfter,l));s.current?.let{ProfileFact(t("নথির বর্তমান অবস্থা","Current document status"),taxRecordState(it.status,l))}};Text(t("আগের প্রমাণ অক্ষত। এই রসিদ স্বয়ংক্রিয় অনুমোদন বা কর কর্তৃপক্ষের যাচাই নয়।","Earlier evidence was preserved. Filing is not automatic approval or tax-authority verification."))}
   f!=null->{Text(t("জমার ফল অনিশ্চিত। প্রথমে মূল রসিদ পড়ুন; ফাইল আবার বাছতে হবে না।","The result is uncertain. Read the original receipt first; no file selection is needed."));if(s.missing&&v?.available==true){Text(t("মূল রসিদ এখনো নেই। কেবল একই পর্যালোচিত ফাইল দিয়ে একই জমা আবার পাঠাতে পারবেন।","No original recorded yet. Only the identical reviewed file can be explicitly resubmitted."));OutlinedButton(onClick={select()}){Text(t("একই ফাইল বাছুন","Select the identical file"))};if(s.mime!=null)OutlinedButton(onClick={vm.submit(f.review.expected)}){Text(t("একই ফাইল ও শর্তে আবার পাঠান","Retry the identical file and terms"))}}}
   v==null->Text(t("ব্যক্তিগত জমার ব্যবস্থা যাচাই করা যায়নি।","Could not verify the private evidence service."))
   !v.available->Text(t("এই অ্যাকাউন্টে নিরাপদ ব্যক্তিগত আপলোড চালু নেই। কোনো ফাইল বাছা বা পাঠানো হবে না।","Private evidence upload is not available for this account. No file will be selected or sent."),modifier=Modifier.testTag("tax-cert-unavailable"))
   else->{Text(if(review==null)t("ব্যক্তিগত টিআইএন সনদ","Private TIN certificate")else t("সনদের জমা পর্যালোচনা","Review certificate filing"),fontWeight=FontWeight.Bold,modifier=Modifier.testTag(if(review==null)"tax-cert-select"else "tax-cert-review"));ProfileCard{ProfileFact(t("নম্বরের মাস্ক","Current masked reference"),v.expected?.masked?.let(l::digits)?:t("নেই","Not recorded"));ProfileFact(t("গ্রহণযোগ্য ছবি","Accepted image"),"JPEG, PNG, WebP");ProfileFact(t("সীমা","Limit"),t("৫ মেবিবাইট · একক ছবি","5 MiB · single image"));s.mime?.let{ProfileFact(t("বাছা ফাইল","Selected file"),it+" · "+l.digits(s.size.toString())+" "+t("বাইট","bytes"));ProfileFact(t("মাত্রা","Dimensions"),l.digits(s.width.toString())+" × "+l.digits(s.height.toString()))}}
    Text(t("বাছা ছবির মূল বাইট ও ভেতরের মেটাডেটা ব্যক্তিগত পর্যালোচনায় যাবে। সাধারণ টিকিট, প্রোফাইল বা জনসমক্ষে প্রকাশিত হবে না।","The selected image's original bytes and embedded metadata go to private review, not a general ticket, profile or public listing."))
    if(review!=null){Text(t("আগের প্রমাণ রাখা হবে। নতুন নথি অপেক্ষমাণ থাকবে এবং প্রতিষ্ঠানের অনুমোদন পুনঃপর্যালোচনায় যেতে পারে।","Earlier evidence is preserved. The new record starts pending and existing business approval may return to review."));Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Checkbox(consent,{consent=it},Modifier.testTag("tax-cert-consent"));Text(t("এই ব্যক্তিগত জমা ও পর্যালোচনায় সম্মত","I accept this private filing and review"))}}
    else if(s.mime!=null)TextButton(onClick=vm::discard){Text(t("ফাইল বাদ দিন","Discard selected file"))}}
  }
  when(s.issue){"file"->Text(t("একটি বৈধ একক ছবি বাছুন। আকার, ধরন বা মাত্রা মেলেনি।","Choose a valid, single image. The type, byte limit or dimensions did not match."));"different"->Text(t("এটি মূল পর্যালোচিত ফাইল নয়। কিছু পাঠানো হয়নি।","This is not the originally reviewed file. Nothing was sent."));"cancel"->Text(t("ফাইল বাছা বন্ধ হয়েছে। কিছু জমা হয়নি।","Selection was cancelled. Nothing was filed."));"storage"->Text(t("মূল রসিদের কী রাখা যায়নি। জমা পাঠানো হয়নি।","Could not retain the original key. No submission was sent."));"review_again"->Text(t("জমা নেওয়া হয়নি। বর্তমান নথি বা ছবির শর্ত আবার দেখুন।","The filing was refused. Review the current record and image again."))}
 }
}
