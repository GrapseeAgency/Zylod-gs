package com.zylod.wholesale.ui.delivery
import android.content.Context
import android.content.SharedPreferences
import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.reviews.prepareReviewPhoto
import kotlinx.coroutines.*

@Composable internal fun DriverPhotoScreen(r:ShipmentRoute,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val t=l::t
 val vm:DriverPhotoViewModel=viewModel(key="private-shipment-photo:"+r.query()){DriverPhotoViewModel(ctx)};val st by vm.state.collectAsStateWithLifecycle()
 var panel by remember(r){mutableStateOf("")};var note by remember(r){mutableStateOf("")};var input by remember(r){mutableStateOf<ByteArray?>(null)}
 var preparing by remember{mutableStateOf(false)};var invalid by remember{mutableStateOf(false)};var generation by remember(r){mutableIntStateOf(0)};var selectedAssignment by remember(r){mutableStateOf<String?>(null)}
 val scope=rememberCoroutineScope();val lifecycle=LocalLifecycleOwner.current.lifecycle
 val current=vm.active(r);val b=st.book?.takeIf{current};val s=st.selected?.takeIf{current};val orig=st.filed?.takeIf{current}
 val pending=st.pending?.takeIf{current}
 fun resetDraft(){generation++;selectedAssignment=null;input=null;note="";invalid=false;preparing=false}
 DisposableEffect(vm,r){
    val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
    val observer=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){resetDraft();panel="";vm.load(r)}}
    val life=LifecycleEventObserver{_,event->if(event==Lifecycle.Event.ON_STOP)vm.hidePrivateImage(r)}
    cfg.registerOnSharedPreferenceChangeListener(observer);sec.registerOnSharedPreferenceChangeListener(observer);lifecycle.addObserver(life);vm.load(r)
    onDispose{lifecycle.removeObserver(life);cfg.unregisterOnSharedPreferenceChangeListener(observer);sec.unregisterOnSharedPreferenceChangeListener(observer);vm.hidePrivateImage(r)}
 }
 LaunchedEffect(s?.id,s?.access?.expiresAt,st.pixels!=null){if(s!=null&&st.pixels!=null){val time=whenMs(s.access?.expiresAt)?:0L;delay((time-System.currentTimeMillis()).coerceIn(0L,120000L));vm.hidePrivateImage(r)}}
 val pick=rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()){uri->
    if(uri!=null&&current&&selectedAssignment!=null&&b?.capabilities?.canUpload==true&&b.assignmentId==selectedAssignment){
      val n=generation;val a=selectedAssignment;preparing=true;input=null
      scope.launch{try{val bytes=prepareReviewPhoto(ctx,uri);require(bytes.size in 1..maxPrivatePhotoBytes)
       if(generation==n&&selectedAssignment==a&&vm.active(r)){input=bytes;invalid=false}}
       catch(e:CancellationException){throw e}catch(_:Exception){if(generation==n)invalid=true}finally{if(generation==n)preparing=false}}
    }}
 val back:()->Unit={if(s!=null)vm.hidePrivateImage(r)else if(panel.isNotBlank()){panel="";resetDraft()}else onBack?.invoke()}
 BackHandler(s!=null||panel.isNotBlank()){back()}
 LaunchedEffect(pending!=null,orig?.id){if(pending!=null||orig!=null){resetDraft();panel=""}}
 Scaffold(containerColor=Color(0xfffbfaf9),topBar={StatementHeader(t("ডেলিভারির প্রমাণ","Delivery evidence"),l,back)}){pad->
  key(panel,s?.id,orig?.id,pending!=null){Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(14.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
   StatementSection{StatementFact(t("অর্ডার","Order"),r.order);StatementFact(t("চালান","Shipment"),r.shipment!!)}
   when{
    pending!=null->{StatementNotice(if(st.reason=="not_recorded")t("মূল রসিদ এখনও পাওয়া যায়নি। নতুন ছবি জমা দেবেন না।","No original receipt is recorded yet. Do not file another photo.")else t("ছবি জমার ফল অনিশ্চিত। মূল রসিদ পড়ুন।","Filing outcome is unconfirmed. Check its original receipt."))
       PButton(t("মূল জমা দেখুন","Read original filing"),"photo-recover",!st.busy){vm.recover(r)}}
    st.busy->LinearProgressIndicator(Modifier.fillMaxWidth())
    st.error!=null->StatementProblem(st.error!!,l,{resetDraft();vm.load(r)}){openPage("login","")}
    orig!=null->{Text(t("চালকের ছবি নথিভুক্ত","Driver photo filed"),Modifier.testTag("photo-original"),fontSize=19.sp,fontWeight=FontWeight.Bold)
        PhotoMeta(orig);PButton(t("বর্তমান ছবির তালিকা","Current photos"),"photo-return"){vm.load(r)}}
    s!=null->{PhotoMeta(s);val bytes=st.pixels
       if(bytes!=null){
         val bitmap by produceState<android.graphics.Bitmap?>(null,bytes){value=withContext(Dispatchers.Default){
           val o=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(bytes,0,bytes.size,o)
           if(o.outWidth!=s.width||o.outHeight!=s.height||o.outMimeType!="image/jpeg")null else BitmapFactory.decodeByteArray(bytes,0,bytes.size)
         }}
         bitmap?.let{Image(it.asImageBitmap(),t("নির্বাচিত চালকের ছবি","Selected driver photograph"),Modifier.fillMaxWidth().heightIn(max=440.dp).testTag("photo-private-pixels"))}
       }else{StatementNotice(t("ছবির অনুমতি মেয়াদোত্তীর্ণ অথবা ফাইল অনুপলব্ধ। বর্তমান তালিকা থেকে নতুন অনুমতি নিন।","Access expired or the image is unavailable. Refresh the private list before opening it again."))
          PButton(t("তালিকা আবার পড়ুন","Refresh private list"),"photo-refresh"){vm.load(r)}}}
    b!=null->when(panel){
    "proof"->{Text(t("চালানের প্রমাণ দেখুন","Shipment evidence"),fontSize=19.sp,fontWeight=FontWeight.Bold)
       StatementSection{StatementFact(t("প্রাপকের স্বাক্ষর","Recipient signature"),t("নথিভুক্ত নেই","Not recorded"));StatementFact(t("চালকের ছবি","Assigned-driver photos"),l.qty(b.assets.size.toDouble()))}
       if(b.assets.isEmpty())StatementNotice(t("এই চালানের কোনো ছবি নথিভুক্ত নেই। ট্র্যাকিং ঘটনা ছবি বা স্বাক্ষর নয়।","No photo has been filed for this shipment. A tracking event is not an image or signature."))
       b.assets.forEach{photo->PhotoMeta(photo);if(photo.access!=null)PButton(t("ব্যক্তিগত ছবি খুলুন","Open private image"),"photo-open-"+photo.id){vm.open(r,photo)}
          else StatementNotice(t("ছবিটি এখন দেখা যাচ্ছে না।","Image access is unavailable."))}}
    "upload","review"->if(b.capabilities.canUpload&&b.viewerRole=="driver"&&b.assignmentId!=null){
       if(panel=="review"){
         Text(t("ছবি জমার আগে দেখুন","Review photo before filing"),fontSize=19.sp,fontWeight=FontWeight.Bold)
         StatementSection{StatementFact(t("দায়িত্ব","Assignment"),b.assignmentId);StatementFact(t("ছবি","Image"),t("একটি প্রস্তুত ছবি","One prepared photo"));if(note.isNotBlank())Text(note,Modifier.padding(12.dp))}
         input?.let{val bitmap=remember(it){BitmapFactory.decodeByteArray(it,0,it.size,BitmapFactory.Options().apply{inSampleSize=2})};bitmap?.let{im->Image(im.asImageBitmap(),t("জমার আগের ছবি","Preview of selected photo"),Modifier.fillMaxWidth().heightIn(max=260.dp))}}
         PButton(t("এই চালানে ছবি জমা দিন","File for this shipment"),"photo-file",input!=null&&selectedAssignment==b.assignmentId){input?.let{vm.file(r,b.assignmentId,note,it)}}
         PButton(t("সংশোধন","Edit"),"photo-edit"){panel="upload"}
       }else{
         Text(t("ডেলিভারির ছবি জমা","File a delivery photo"),fontSize=19.sp,fontWeight=FontWeight.Bold)
         PButton(t("ডিভাইস থেকে ছবি বাছুন","Choose a photo"),"photo-pick",!preparing){selectedAssignment=b.assignmentId;pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))}
         if(preparing)LinearProgressIndicator(Modifier.fillMaxWidth())
         if(invalid)StatementNotice(t("ছবি পড়া যায়নি বা প্রস্তুত ছবিটি ২ মেগাবাইটের বেশি।","Image unreadable or prepared image exceeds 2 MiB."))
         OutlinedTextField(note,{if(it.length<=200)note=it},Modifier.fillMaxWidth().testTag("photo-note"),label={Text(t("নোট (ঐচ্ছিক)","Optional note"))})
         PButton(t("জমার আগে দেখুন","Review before filing"),"photo-review",input!=null&&!preparing){panel="review"}
       }
    }else StatementNotice(t("এই অ্যাকাউন্টের জন্য প্রমাণের ছবি জমা দেওয়া সম্ভব নয়। কোনো ছবি চাওয়া, তোলা বা পাঠানো হয়নি।","This account cannot file a photo. No image was requested, captured, or sent."))
    else->{Text(t("চালকের নথিভুক্ত ডেলিভারি ছবি","Recorded driver photographs"),fontSize=19.sp,fontWeight=FontWeight.Bold)
       StatementNotice(t("ছবি কেবল চালকের নথি। এটি প্রাপকের স্বাক্ষর, ক্রেতার গণনা বা ক্যারিয়ারের যাচাই নয়।","A photo records what the driver submitted. It is not a recipient signature, buyer count or carrier verification."))
       PButton(t("চালানের প্রমাণ দেখুন","View evidence"),"shipment-view-proof"){panel="proof"}
       PButton(t("ছবি জমার ব্যবস্থা","Photo filing availability"),"shipment-proof-upload"){panel="upload"}
       if(b.viewerRole=="buyer")PButton(t("পণ্য গণনার রসিদ","Goods count receipt"),"photo-counts"){openPage("delivery-confirmation",r.query())}}
   }
   else->StatementNotice(t("চালানের অনুমতি যাচাই করা যায়নি।","Shipment access could not be verified."))
   }
  }}
 }}
@Composable private fun PhotoMeta(p:DriverPhoto){val l=statementLabels();val t=l::t;StatementSection{
 StatementFact(t("ছবির রেফারেন্স","Photo reference"),p.id);StatementFact(t("দায়িত্ব","Assignment"),p.assignmentId)
 StatementFact(t("জমার সময় (ঢাকা)","Filed (Dhaka)"),l.orderDate(p.uploadedAt)?:t("নথিতে নেই","Unrecorded"));if(p.note.isNotBlank())Text(p.note,Modifier.padding(12.dp))
}}
@Composable private fun PButton(text:String,tag:String,enabled:Boolean=true,action:()->Unit){OutlinedButton(action,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag),enabled=enabled){Text(text)}}
