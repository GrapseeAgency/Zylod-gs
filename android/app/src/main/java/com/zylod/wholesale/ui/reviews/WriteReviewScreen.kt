package com.zylod.wholesale.ui.reviews

import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.ZylodLanguage

private enum class ReviewPane { Edit,Preview,Media,Source }
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun WriteReviewScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val app=LocalContext.current.applicationContext;val key=remember(query){selectedReviewProduct(query)}
    val vm:WriteReviewViewModel=viewModel(key="native-review-editor-"+pageId+"-"+key){WriteReviewViewModel(app,key)}
    val s by vm.state.collectAsStateWithLifecycle()
    val l=LocalZylodLanguage.current;val t=l::choose
    var pane by rememberSaveable(pageId,key){mutableStateOf(if(pageId=="upload-review-photos") ReviewPane.Media else ReviewPane.Edit)}
    val pref=remember{ZylodApp.instance.securePrefs}
    DisposableEffect(vm){
        val changed=SharedPreferences.OnSharedPreferenceChangeListener{_,field->if(field=="auth_token")vm.load()}
        pref.registerOnSharedPreferenceChangeListener(changed);vm.load()
        onDispose{pref.unregisterOnSharedPreferenceChangeListener(changed)}
    }
    var validation by remember{mutableStateOf<ReviewDraftIssue?>(null)}
    val starsFocus=remember{FocusRequester()};val textFocus=remember{FocusRequester()}
    fun back(){when(pane){ReviewPane.Source->pane=ReviewPane.Media;ReviewPane.Media,ReviewPane.Preview->pane=ReviewPane.Edit;ReviewPane.Edit->onBack?.invoke()}}
    BackHandler(enabled=pane!=ReviewPane.Edit){back()}
    val canEdit=s.product!=null && s.pending==null && s.receipt==null && s.existing==null && !s.busy
    val terminal=s.existing?:s.receipt
    val media=pane==ReviewPane.Media || pane==ReviewPane.Source
    val title=if(media)t("পর্যালোচনার ছবি","Review photos") else t("পর্যালোচনা লিখুন","Write a review")
    val clickTarget=Modifier.fillMaxWidth().heightIn(min=48.dp)
    fun preview(){validation=s.draft.issue()
        when(validation){ReviewDraftIssue.Stars->starsFocus.requestFocus();ReviewDraftIssue.Text,ReviewDraftIssue.Length->textFocus.requestFocus()
            null->if(s.localPhotos.isEmpty())pane=ReviewPane.Preview else pane=ReviewPane.Media;else->Unit}}
    Scaffold(topBar={TopAppBar(title={Text(title)},navigationIcon={IconButton(onClick={back()}){Icon(Icons.AutoMirrored.Outlined.ArrowBack,t("ফিরে যান","Back"))}})},
        bottomBar={
            if(s.product!=null && !s.busy && terminal==null){
                Surface(tonalElevation=1.dp){Column(Modifier.fillMaxWidth().navigationBarsPadding().imePadding().padding(horizontal=16.dp,vertical=8.dp)){
                    when{
                        s.pending!=null && s.confirmedAbsent->Button(onClick={vm.submit(true)},modifier=clickTarget.testTag("review-send-same")){Text(t("একই পর্যালোচনা এখন জমা দিন","Submit this same review now"))}
                        s.pending!=null->OutlinedButton(onClick={vm.submit(false,true)},modifier=clickTarget.testTag("review-recover")){Text(t("আগের জমার রসিদ খুঁজুন","Check the earlier filing"))}
                        pane==ReviewPane.Edit->Button(enabled=canEdit,onClick={preview()},modifier=clickTarget.testTag("review-preview")){Text(t("প্রকাশের আগে দেখে নিন","Review before posting"))}
                        pane==ReviewPane.Preview->Button(enabled=canEdit,onClick={vm.submit(true)},modifier=clickTarget.testTag("review-submit")){Text(t("পর্যালোচনা জমা দিন","Submit review"))}
                        pane==ReviewPane.Media->Button(onClick={pane=ReviewPane.Edit},enabled=s.localPhotos.isEmpty(),modifier=clickTarget.testTag("review-photos-done")){Text(t("মতামতে ফিরুন","Back to review"))}
                        else->OutlinedButton(onClick={pane=ReviewPane.Media},modifier=clickTarget){Text(t("বাতিল","Cancel"))}
                    }
                }}
            }
        }){inset->
        key(pane){Column(Modifier.fillMaxSize().padding(inset).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)){
            if(s.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
            s.product?.let{p->Text(p.name?.takeIf(String::isNotBlank)?:t("আগের পণ্যের রসিদ","Previously selected product"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
            s.issue?.let{err->Text(err.text(l),color=if(err in setOf(ComposerIssue.Unknown,ComposerIssue.NoReceipt,ComposerIssue.Existing))MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error)}
            if(s.product==null){
                when(s.issue){
                    ComposerIssue.Login->Button(onClick={openPage("login","")},modifier=clickTarget){Text(t("ক্রেতা হিসেবে প্রবেশ করুন","Sign in as a buyer"))}
                    ComposerIssue.Select,ComposerIssue.Missing->OutlinedButton(onClick={openPage("product-list","")},modifier=clickTarget){Text(t("পণ্য বেছে নিন","Choose a product"))}
                    ComposerIssue.Buyer,null->Unit
                    else->OutlinedButton(onClick=vm::load,modifier=clickTarget){Text(t("আবার দেখুন","Retry"))}
                }
            }else if(terminal!=null){
                Text(if(s.receipt!=null)t("পর্যালোচনা জমা হয়েছে","Review filed") else t("আপনার আগের পর্যালোচনা","Your existing review"),style=MaterialTheme.typography.titleLarge)
                Text(l.digits(terminal.rating.toString())+" / "+l.digits("5")+" ★");terminal.title?.takeIf(String::isNotBlank)?.let{Text(it)}
                terminal.comment?.takeIf(String::isNotBlank)?.let{Text(it)}
                Text(if(terminal.verifiedPurchase==true)t("নথিভুক্ত কেনাকাটা যাচাই হয়েছে","Recorded purchase verified") else t("যাচাইকৃত কেনাকাটার চিহ্ন নেই","Not marked as a verified purchase"))
                terminal.id?.let{Text(t("নথি: ","Record: ")+it,style=MaterialTheme.typography.bodySmall)}
                OutlinedButton(onClick={openPage("product-reviews-list","productId="+Uri.encode(s.product?.id))},modifier=clickTarget){Text(t("পণ্যের পর্যালোচনা দেখুন","View product reviews"))}
            }else if(s.pending!=null || pane==ReviewPane.Preview){
                Text(t("প্রকাশের আগে দেখে নিন","Review before posting"),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                ReviewSummary(s,l)
                if(s.pending==null)OutlinedButton(onClick={pane=ReviewPane.Edit},modifier=clickTarget){Text(t("মন্তব্য সম্পাদনা","Edit feedback"))}
                else if(s.confirmedAbsent)OutlinedButton(onClick=vm::editAfterAbsent,modifier=clickTarget){Text(t("খসড়া সম্পাদনা করুন","Edit the draft instead"))}
            }else if(media){
                ReviewPhotoPanel(s,vm,pane==ReviewPane.Source,{pane=ReviewPane.Source},{pane=ReviewPane.Media})
            }else{
                Text(t("পণ্যের মান ও ডেলিভারি নিয়ে মতামত দিন।","Share your experience of the product and its delivery."),color=MaterialTheme.colorScheme.onSurfaceVariant)
                Text(t("আপনার রেটিং","Your rating"),style=MaterialTheme.typography.titleMedium)
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(4.dp)){
                    (1..5).forEach{i->FilterChip(s.draft.stars==i,{vm.edit(s.draft.copy(stars=i));validation=null},enabled=canEdit,
                        label={Text(l.digits(i.toString())+" ★")},modifier=Modifier.heightIn(min=48.dp).then(if(i==1)Modifier.focusRequester(starsFocus)else Modifier).testTag("review-star-"+i))}
                }
                if(validation==ReviewDraftIssue.Stars)Text(t("১ থেকে ৫-এর মধ্যে একটি রেটিং বেছে নিন।","Choose a rating from 1 to 5."),color=MaterialTheme.colorScheme.error)
                OutlinedTextField(value=s.draft.title,onValueChange={vm.edit(s.draft.copy(title=it));validation=null},enabled=canEdit,
                    label={Text(t("শিরোনাম (ঐচ্ছিক)","Headline (optional)"))},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("review-title"))
                OutlinedTextField(value=s.draft.comment,onValueChange={vm.edit(s.draft.copy(comment=it));validation=null},enabled=canEdit,
                    label={Text(t("মতামত","Feedback"))},placeholder={Text(t("আপনার অভিজ্ঞতা লিখুন","Describe your experience"))},minLines=3,
                    supportingText={Text(l.digits(s.draft.comment.length.toString())+" / "+l.digits("4000"))},
                    modifier=Modifier.fillMaxWidth().focusRequester(textFocus).testTag("review-comment"))
                if(validation==ReviewDraftIssue.Text || validation==ReviewDraftIssue.Length)Text(t("শিরোনাম বা মতামত লিখুন। শিরোনাম সর্বোচ্চ ১৬০, মতামত ৪০০০ অক্ষর।","Write a headline or feedback. Limit: 160 and 4,000 characters respectively."),color=MaterialTheme.colorScheme.error)
                OutlinedButton(onClick={pane=ReviewPane.Media},enabled=canEdit,modifier=clickTarget.testTag("review-add-photos")){
                    Text(t("ছবি যোগ করুন","Add photos")+" · "+l.digits(s.draft.photos.size.toString())+" / "+l.digits("5"))
                }
                Text(t("এই ডিভাইসে খসড়া আপনার ক্রেতা অ্যাকাউন্ট ও পণ্যের জন্য আলাদা থাকে।","This device saves your draft only for this buyer account and product."),style=MaterialTheme.typography.bodySmall)
            }
        }}
    }
}

@Composable private fun ReviewSummary(s:ReviewComposer,l:ZylodLanguage){
    val d=s.draft;val t=l::choose
    OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
        Text(t("রেটিং: ","Rating: ")+l.digits(d.stars.toString())+" / "+l.digits("5"))
        if(d.title.isNotBlank())Text(d.title.trim(),fontWeight=FontWeight.SemiBold)
        if(d.comment.isNotBlank())Text(d.comment.trim())
        Text(l.digits(d.photos.size.toString())+t("টি নিশ্চিত ছবি"," confirmed photos"))
        d.photos.forEach{ref->AsyncImage(storedReviewImage(s.origin.orEmpty(),ref),t("সংযুক্ত ছবি","Attached photo"),modifier=Modifier.fillMaxWidth().heightIn(min=64.dp,max=150.dp),contentScale=ContentScale.Fit)}
    }}
}
private fun ComposerIssue.text(l:ZylodLanguage)=l.choose(when(this){
    ComposerIssue.Select->"পর্যালোচনার জন্য একটি নির্দিষ্ট পণ্য বেছে নিন।";ComposerIssue.Login->"ক্রেতা অ্যাকাউন্টে প্রবেশ করা প্রয়োজন।"
    ComposerIssue.Buyer->"পর্যালোচনা শুধু ক্রেতা অ্যাকাউন্ট থেকে জমা দেওয়া যায়।";ComposerIssue.Missing->"এই পণ্যটি এখন পাওয়া যাচ্ছে না।"
    ComposerIssue.Existing->"এই পণ্যের জন্য আপনার একটি পর্যালোচনা আগেই আছে।";ComposerIssue.Limited->"এখন অনুরোধের সীমা শেষ। কিছুক্ষণ পরে চেষ্টা করুন।"
    ComposerIssue.Unknown->"এই খসড়ার জমা নিশ্চিত নয়। রসিদ খোঁজা নতুন পর্যালোচনা তৈরি করবে না।";ComposerIssue.NoReceipt->"এই খসড়ার রসিদ পাওয়া যায়নি। কিছুই নতুন করে জমা হয়নি।"
    ComposerIssue.Changed->"আগের রসিদের সঙ্গে এই খসড়া মেলেনি। দ্বিতীয় পর্যালোচনা জমা হয়নি।";ComposerIssue.Storage->"খসড়া ডিভাইসে সংরক্ষণ করা যায়নি।"
    ComposerIssue.Photo->"ছবিটি প্রস্তুত বা সংরক্ষণ করা নিশ্চিত হয়নি। ফাইলটি দেখুন, আবার চেষ্টা করুন বা সরান।"
    ComposerIssue.Rejected->"সার্ভার খসড়াটি গ্রহণ করেনি।";ComposerIssue.Unavailable->"নথি এখন যাচাই করা যাচ্ছে না।"
},when(this){ComposerIssue.Select->"Choose a specific product to review.";ComposerIssue.Login->"Buyer sign-in is required."
    ComposerIssue.Buyer->"Only buyer accounts can file a review.";ComposerIssue.Missing->"This product is currently unavailable."
    ComposerIssue.Existing->"You already have a review for this product.";ComposerIssue.Limited->"Request limit reached. Try again later."
    ComposerIssue.Unknown->"Filing is unconfirmed. Checking for a receipt never creates a review.";ComposerIssue.NoReceipt->"No receipt was found for this draft. Nothing new was filed."
    ComposerIssue.Changed->"The earlier receipt does not match this draft. No second review was filed.";ComposerIssue.Storage->"The device could not save this draft."
    ComposerIssue.Photo->"Photo preparation or storage is unconfirmed. Check the file, retry it, or remove it.";ComposerIssue.Rejected->"The server did not accept this draft.";ComposerIssue.Unavailable->"The record cannot be verified right now."})
