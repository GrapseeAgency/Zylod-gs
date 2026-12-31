package com.zylod.wholesale.ui.account

import android.Manifest
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.AccountRow
import com.zylod.wholesale.ui.profile.publicOwnerAvatar
import com.zylod.wholesale.ui.reviews.prepareReviewPhoto
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import java.io.File
import java.util.UUID
import kotlinx.coroutines.*

@Composable fun ProfilePhotoScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,cropEntry:Boolean=false){
 val ctx=LocalContext.current.applicationContext;val t=LocalZylodLanguage.current::choose
 val vm:ProfilePhotoViewModel=viewModel(key="reviewed-owner-photo-090"){ProfilePhotoViewModel(ctx)}
 val s by vm.state.collectAsStateWithLifecycle()
 DisposableEffect(vm){
  val config=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val secure=ZylodApp.instance.securePrefs
  val l=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")vm.load()}
  config.registerOnSharedPreferenceChangeListener(l);secure.registerOnSharedPreferenceChangeListener(l);vm.load()
  onDispose{config.unregisterOnSharedPreferenceChangeListener(l);secure.unregisterOnSharedPreferenceChangeListener(l)}
 }
 val p=s.current?.takeIf{vm.active()}
 if(p==null){AuthReferenceFrame(t("প্রোফাইল ছবি","Profile photo"),onBack,if(s.guest)t("লগইন","Sign in")else t("আবার পড়ুন","Read again"),{if(s.guest)openPage("login","")else vm.load()},enabled=!s.busy){
   if(s.busy)LinearProgressIndicator(Modifier.fillMaxWidth())else{
    s.receipt?.let{Text(t("মূল পরিবর্তনের রসিদ নথিভুক্ত।","The original change was recorded."))}
    Text(if(s.guest)t("নিজের ছবি পরিচালনা করতে লগইন করুন।","Sign in to manage your photo.")else t("বর্তমান ছবি যাচাই করা যায়নি। অনুমান করে বদলানো যাবে না।","The current photo could not be confirmed. No change is available."))
   }
 };return}
 key(vm.origin(),p.ownerId,p.revision,p.avatarUrl){
  ReviewedPhotoBody(vm,p,s,onBack,cropEntry)
 }
}
@Composable private fun ReviewedPhotoBody(vm:ProfilePhotoViewModel,p:CurrentAvatar,s:PhotoUi,onBack:(()->Unit)?,cropEntry:Boolean){
 val ctx=LocalContext.current;val lang=LocalZylodLanguage.current;val t=lang::choose;val scope=rememberCoroutineScope()
 var section by remember{mutableStateOf(if(cropEntry)"source" else "home")};var source by remember{mutableStateOf("")}
 var original by remember{mutableStateOf<Bitmap?>(null)};var crop by remember{mutableStateOf(AvatarCrop())};var reviewed by remember{mutableStateOf<ByteArray?>(null)}
 var working by remember{mutableStateOf(false)};var note by remember{mutableStateOf("")};var pendingFile by rememberSaveable{mutableStateOf<String?>(null)}
 val dir=remember(ctx){File(ctx.cacheDir,"captures")};val prefix="zylod-avatar-"
 fun file(name:String?)=name?.takeIf{it.matches(Regex("zylod-avatar-[a-f0-9-]{36}[.]jpg"))}?.let{File(dir,it)}
 LaunchedEffect(dir){withContext(Dispatchers.IO){dir.listFiles()?.filter{it.name.startsWith(prefix)&&it.name!=pendingFile&&System.currentTimeMillis()-it.lastModified()>86400000L}?.forEach{it.delete()}}}
 fun accept(uri:Uri?,own:File?=null){
  if(uri==null){own?.delete();return};working=true;note=""
  scope.launch{try{
   val clean=prepareReviewPhoto(ctx,uri);val bitmap=withContext(Dispatchers.Default){BitmapFactory.decodeByteArray(clean,0,clean.size)?:error("decode")}
   if(vm.active()&&vm.state.value.current==p){original=bitmap;crop=AvatarCrop();reviewed=null;section="crop"}
  }catch(e:CancellationException){throw e}catch(_:Exception){note=t("ছবি পড়া যায়নি। একক JPEG, PNG বা WebP বাছুন (সর্বোচ্চ ৫ মেগাবাইট)।","Could not read the photo. Choose a still JPEG, PNG or WebP (up to 5 MB).")}
  finally{own?.delete();working=false}}
 }
 val gallery=rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()){accept(it)}
 val camera=rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()){ok->
  val f=file(pendingFile);pendingFile=null
  if(ok&&f!=null)accept(FileProvider.getUriForFile(ctx,ctx.packageName+".fileprovider",f),f)else{f?.delete();note=t("ক্যামেরা থেকে কোনো ছবি নেওয়া হয়নি।","No camera photo was selected.")}
 }
 fun startCamera(){runCatching{
  dir.mkdirs();val x=File(dir,prefix+UUID.randomUUID()+".jpg");check(x.createNewFile());pendingFile=x.name
  camera.launch(FileProvider.getUriForFile(ctx,ctx.packageName+".fileprovider",x))
 }.onFailure{file(pendingFile)?.delete();pendingFile=null;note=t("এই ডিভাইসে ক্যামেরা খোলা যায়নি। গ্যালারি ব্যবহার করতে পারেন।","The camera could not open on this device. You may use the gallery.")}}
 val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){if(it)startCamera()else note=t("ক্যামেরার অনুমতি নেই। গ্যালারি বেছে নিতে পারেন।","Camera permission was not granted. You can choose the gallery.")}
 val sourceImage=original;val finalPreview=remember(reviewed){reviewed?.let{BitmapFactory.decodeByteArray(it,0,it.size)}}
 fun back(){if(s.busy||working)return;when(section){"review"->section="crop";"crop"->{original=null;reviewed=null;section="source"};"source","remove","abandon"->{section="home";note=""};else->onBack?.invoke()}}
 BackHandler(section!="home"||working||s.busy){back()}
 val status=when(s.error){"changed"->t("অন্য জায়গায় ছবি বদলেছে। বর্তমান ছবি আবার পড়ে দেখুন।","The photo changed elsewhere. Read and review the current photo again.");"rejected"->t("সার্ভার এই ছবি বা পরিবর্তন গ্রহণ করেনি।","The server refused this photo or change.");"disk"->t("এই ডিভাইসে রসিদের কী রাখা যায়নি।","Could not safely retain the receipt key on this device.");else->""}
 val title=when(section){"source"->t("ছবি বেছে নিন","Choose a photo");"crop"->t("ছবি কাটছাঁট","Crop photo");"remove"->t("ছবি সরান","Remove photo");else->t("প্রোফাইল ছবি","Profile photo")}
 val label=when{section=="abandon"->t("নতুন করে পর্যালোচনা","Start a new review");s.pending->t("মূল রসিদ আবার পড়ুন","Check original receipt");s.error=="changed"->t("বর্তমান ছবি পড়ুন","Read current photo");section=="source"->t("বেছে নিন","Choose");section=="crop"->t("কাটছাঁট রাখুন","Use this crop");section=="review"->t("প্রকাশ্য ছবি সংরক্ষণ","Save public photo");section=="remove"->t("নিশ্চিত করে সরান","Confirm removal");else->t("ছবি বেছে নিন","Choose a photo")}
 AuthReferenceFrame(title,{back()},label,{
   when{section=="abandon"->{section="home";vm.reviewAgainAfterMissing()};s.pending->vm.checkOriginal();s.error=="changed"->vm.load()
    section=="source"&&source=="camera"->{if(ContextCompat.checkSelfPermission(ctx,Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)startCamera()else permission.launch(Manifest.permission.CAMERA)}
    section=="source"&&source=="gallery"->runCatching{gallery.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))}.onFailure{note=t("গ্যালারি খোলা যায়নি।","The gallery could not open.")}
    section=="crop"&&sourceImage!=null->{working=true;scope.launch{try{val bytes=withContext(Dispatchers.Default){val image=cropAvatarPixels(sourceImage,crop);try{encodeReviewedAvatar(image)}finally{image.recycle()}};if(vm.active()&&vm.state.value.current==p){reviewed=bytes;section="review"}}catch(e:CancellationException){throw e}catch(_:Exception){note=t("ছবির কাটছাঁট প্রস্তুত করা যায়নি।","The cropped photo could not be prepared.")}finally{working=false}}}
    section=="review"->reviewed?.let{vm.replace(p,it)};section=="remove"->vm.remove(p);else->{section="source";source=""}
   }
 },enabled=!s.busy&&!working&&(s.pending||s.error=="changed"||section!="source"||source.isNotEmpty())&&(section!="crop"||sourceImage!=null)){
   if(s.busy||working)LinearProgressIndicator(Modifier.fillMaxWidth())
   if(note.isNotBlank())Text(note);if(status.isNotBlank())Text(status)
   when{
    section=="abandon"->Text(t("শেষবার পড়ার সময় মূল রসিদ ছিল না। এটি বাতিলের প্রমাণ নয়। পুরনো কী থেকে সরে এসে বর্তমান সার্ভার ছবি আবার পর্যালোচনা করবেন?","There was no original receipt at the last read. This does not confirm cancellation. Leave the old key and review the current server photo afresh?"))
    s.pending->{Text(if(s.error=="notYet")t("মূল রসিদ এখনও নথিভুক্ত পাওয়া যায়নি।","The original filing has not been found yet.")else t("পরিবর্তনের ফল অনিশ্চিত। কোনো ছবি আবার পাঠানো হবে না।","The outcome is uncertain. No photo will be sent again."),Modifier.testTag("avatar-unknown"));if(s.error=="notYet")AccountRow(t("পুরনো কী ছেড়ে নতুন পর্যালোচনা","Leave old key and review afresh"),null,"RefreshCw","avatar-review-again"){section="abandon"}}
    section=="source"->{Text(t("উৎস বেছে নিন","Choose source"),fontWeight=FontWeight.Bold);for(k in listOf("camera","gallery")){
      val n=if(k=="camera")t("ক্যামেরা","Camera")else t("গ্যালারি","Gallery")
      Surface(onClick={source=k},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("avatar-source-"+k)){Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=source==k,onClick=null);Spacer(Modifier.width(12.dp));Text(n)}}
    };Text(t("ক্যামেরা বেছে নিলেই অনুমতি চাওয়া হবে। গ্যালারি থেকে শুধু আপনার বাছা ছবি পড়া হয়।","Camera permission is requested only for camera capture. The picker grants access only to your selected photo."))}
    section=="crop"||section=="review"->{Text(if(section=="crop")t("বর্গাকার ফ্রেম","Square frame")else t("প্রকাশের আগে দেখে নিন","Review before publication"),fontWeight=FontWeight.Bold)
      Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center){if(section=="review")finalPreview?.let{Image(it.asImageBitmap(),t("প্রকাশের জন্য প্রস্তুত ছবি","Exact prepared image"),Modifier.size(220.dp).testTag("avatar-crop-pixels"),contentScale=ContentScale.Fit)}else sourceImage?.let{bitmap->
        val im=remember(bitmap){bitmap.asImageBitmap()};val w=crop.window(im.width,im.height)
        Canvas(Modifier.size(220.dp).testTag("avatar-crop-pixels")){drawImage(im,srcOffset=IntOffset(w.x,w.y),srcSize=IntSize(w.side,w.side),dstSize=IntSize(size.width.toInt(),size.height.toInt()))}
      }}
      if(section=="crop"){Text(t("জুম","Zoom"));Slider(crop.zoom,{crop=crop.copy(zoom=it)},valueRange=1f..4f,modifier=Modifier.testTag("avatar-zoom"))
       Text(t("ডানে বা বামে","Horizontal position"));Slider(crop.across,{crop=crop.copy(across=it)},modifier=Modifier.testTag("avatar-horizontal"))
       Text(t("উপরে বা নিচে","Vertical position"));Slider(crop.down,{crop=crop.copy(down=it)},modifier=Modifier.testTag("avatar-vertical"))
      }else Text(t("নিশ্চিত করলে এই কাটছাঁট করা ছবিটি প্রকাশ্য প্রোফাইলে দেখা যাবে। মূল ফাইল বা ছবির অবস্থানের তথ্য পাঠানো হয় না।","Confirming makes this cropped photo public. The original file and its location metadata are not sent."),Modifier.testTag("avatar-review"))}
    section=="remove"->{Text(t("বর্তমান ছবি সরাবেন?","Remove the reviewed photo?"),fontWeight=FontWeight.Bold);PhotoBadge(p,vm.origin());Text(if(p.currentManagedBytesRevocable)t("এই প্রোফাইল ছবির বর্তমান প্রকাশ্য লিংক সরানো হবে। অন্যের সংরক্ষিত কপি মুছে যায় না।","The currently managed public link is retired. Copies already saved by others are not erased.")else t("পুরনো ছবির রেফারেন্সটি সরানো হবে। বাইরের উৎসের কপি সরানোর নিশ্চয়তা নেই।","This legacy photo reference will be removed, not any copy held by its original source."))}
    else->{PhotoBadge(p,vm.origin());s.receipt?.let{Text(if(it.operation=="remove")t("মূল রসিদ: পর্যালোচিত ছবি সরানো হয়েছিল।","Original receipt: the reviewed photo was removed.")else t("মূল রসিদ: বাছা ছবি প্রকাশ করা হয়েছিল।","Original receipt: the reviewed photo was published."),Modifier.testTag("avatar-receipt"));if(it.result!=p.basis())Text(t("বর্তমান ছবি মূল রসিদের পরে বদলেছে।","The current photo changed after that receipt."))}
      AccountRow(t("ছবি তুলুন","Take a photo"),null,"Camera","avatar-camera"){source="camera";section="source"};AccountRow(t("গ্যালারি থেকে বাছুন","Choose from gallery"),null,"Image","avatar-gallery"){source="gallery";section="source"}
      if(p.hasCurrentPhoto)AccountRow(t("ছবি সরান","Remove photo"),null,"Trash2","avatar-remove"){section="remove"}
    }
   }
 }
}
@Composable private fun PhotoBadge(p:CurrentAvatar,base:String){val t=LocalZylodLanguage.current::choose;val url=if(p.publicPhoto==true)publicOwnerAvatar(p.avatarUrl,base) else null
 Column(Modifier.fillMaxWidth(),horizontalAlignment=Alignment.CenterHorizontally){
  Box(Modifier.size(112.dp).clip(CircleShape).background(MaterialTheme.colorScheme.secondaryContainer),contentAlignment=Alignment.Center){
    if(url!=null)AsyncImage(url,t("বর্তমান প্রকাশ্য ছবি","Current public photo"),Modifier.fillMaxSize(),contentScale=ContentScale.Crop)else Text("•",style=MaterialTheme.typography.displayLarge)
  };Text(when(p.source){"managed_public_avatar"->t("বর্তমান প্রকাশ্য ছবি","Current public photo");"legacy_reference"->t("পুরনো ছবির রেফারেন্স; প্রকাশ্যতা নিশ্চিত নয়","Legacy photo reference; public status unconfirmed");else->t("প্রোফাইলে ছবি নেই","No profile photo")},Modifier.testTag("avatar-current"))
 }
}
