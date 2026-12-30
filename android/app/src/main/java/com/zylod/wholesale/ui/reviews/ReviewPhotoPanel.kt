package com.zylod.wholesale.ui.reviews

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import java.io.File

@Composable internal fun ReviewPhotoPanel(s:ReviewComposer,vm:WriteReviewViewModel,chooseSource:Boolean,showSources:()->Unit,showPhotos:()->Unit){
    val ctx=LocalContext.current
    val l=LocalZylodLanguage.current;val t=l::choose
    val controls=Modifier.fillMaxWidth().heightIn(min=48.dp)
    val picksAllowed=!s.busy && (s.draft.photos.size+s.localPhotos.size<reviewPhotoLimit || s.localPhotos.any{it.bytes.isEmpty()})
    // A picker from a previous account/process must never feed the newly opened draft.
    var sessionAtPick by remember{mutableStateOf<String?>(null)}
    var captureName by rememberSaveable {mutableStateOf<String?>(null)}
    val dir=File(ctx.cacheDir,"captures")
    fun captureFile()=captureName?.takeIf{it.matches(Regex("review_[a-zA-Z0-9_-]+\\.jpg"))}?.let{File(dir,it)}
    fun sourceCurrent()=sessionAtPick!=null && sessionAtPick==SessionManager.token()
    val gallery=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->
        if(uri!=null&&sourceCurrent())vm.pick(uri)
        sessionAtPick=null;showPhotos()
    }
    val camera=rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()){ok->
        val f=captureFile();captureName=null
        if(f!=null && ok && sourceCurrent()){
            val uri=FileProvider.getUriForFile(ctx,ctx.packageName+".fileprovider",f)
            vm.pick(uri){f.delete()}
        }else f?.delete()
        sessionAtPick=null;showPhotos()
    }
    fun shoot(){
        if(!sourceCurrent())return
        try{check(dir.isDirectory || dir.mkdirs());val f=File.createTempFile("review_",".jpg",dir)
            captureName=f.name
            camera.launch(FileProvider.getUriForFile(ctx,ctx.packageName+".fileprovider",f))
        }catch(_:Exception){captureFile()?.delete();captureName=null;vm.photoProblem()}
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){ok->if(ok)shoot() else {sessionAtPick=null;vm.photoProblem();showPhotos()}}
    if(chooseSource){
        Text(t("ছবি নেওয়ার মাধ্যম","Photo source"),style=MaterialTheme.typography.titleLarge)
        Text(t("শুধু এই ছবির জন্য প্রয়োজন হলে ক্যামেরার অনুমতি চাওয়া হবে। গ্যালারির জন্য পুরো স্টোরেজের অনুমতি লাগে না।","Camera access is requested only when needed. The gallery does not require full storage access."))
        OutlinedButton(enabled=picksAllowed,onClick={
            sessionAtPick=SessionManager.token()
            if(ContextCompat.checkSelfPermission(ctx,Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)shoot()
            else permission.launch(Manifest.permission.CAMERA)
        },modifier=controls.testTag("review-camera")){Text(t("ছবি তুলুন","Take a photo"))}
        OutlinedButton(enabled=picksAllowed,onClick={sessionAtPick=SessionManager.token();try{gallery.launch("image/*")}catch(_:Exception){sessionAtPick=null;vm.photoProblem()}},
            modifier=controls.testTag("review-gallery")){Text(t("গ্যালারি থেকে নিন","Choose from gallery"))}
        return
    }
    Text(t("পণ্যের বাস্তব ছবি যুক্ত করুন","Add actual product photos"),style=MaterialTheme.typography.titleMedium)
    Text(t("সর্বোচ্চ ৫টি ছবি, প্রতিটি সর্বোচ্চ ৫ এমবি। স্থির JPEG, PNG বা WebP বেছে নিন। ব্যক্তিগত তথ্য যেন ছবিতে না থাকে।",
        "Up to five still JPEG, PNG or WebP photos, 5 MB each. Keep private details out of the picture."))
    OutlinedButton(onClick=showSources,enabled=picksAllowed,modifier=controls.testTag("review-photo-source")){Text(t("ফাইল বাছুন অথবা ছবি তুলুন","Choose a file or take a photo"))}
    Text(t("প্রিভিউ দেখে সংরক্ষণ করলে নতুন JPEG প্রকাশ্য সার্ভারে যায়; মূল ফাইলের নাম ও অবস্থান পাঠানো হয় না। শুধু খসড়া থেকে সরালে প্রকাশ্য ফাইল মুছে যায় না।",
        "Saving a preview sends a new JPEG to public storage without the source name or location metadata. Removing it from the draft does not delete that public file."),style=MaterialTheme.typography.bodySmall)
    s.localPhotos.forEachIndexed{index,p->key(p.key){
        OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(t("ছবি প্রিভিউ ও বাদ দিন","Preview and remove")+" · "+l.digits((index+1).toString()))
            if(p.bytes.isEmpty())Text(t("অস্থায়ী ছবি আর নেই। একই উৎস ফাইল বেছে নিন, অথবা এই খসড়া থেকে সরান।","The temporary copy is missing. Reselect the same source image or remove it from this draft."))
            else AsyncImage(p.bytes,t("নির্বাচিত স্থানীয় ছবি","Selected local photo"),modifier=Modifier.fillMaxWidth().height(160.dp),contentScale=ContentScale.Fit)
            Text(if(p.failed)t("সংরক্ষণ নিশ্চিত নয়। একই ছবি আবার পাঠালে দ্বিতীয় কপি তৈরি হবে না।","Storage is unconfirmed. Retrying this same photo will not create another copy.")
                else t("আপলোড অপেক্ষমাণ","Not uploaded yet"))
            Button(enabled=!s.busy && p.bytes.isNotEmpty(),onClick={vm.upload(p.key)},modifier=controls.testTag("review-photo-upload")){Text(if(p.failed)t("এই ছবি আবার পাঠান","Retry this photo") else t("এই ছবি প্রকাশ্যে সংরক্ষণ করুন","Save this photo publicly"))}
            TextButton(enabled=!s.busy,onClick={vm.removeLocal(p.key)},modifier=controls){Text(t("খসড়া থেকে সরান","Remove from draft"))}
        }}
    }}
    s.draft.photos.forEachIndexed{index,ref->key(ref){
        OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp)){
            var error by remember(ref){mutableStateOf(false)}
            AsyncImage(storedReviewImage(s.origin.orEmpty(),ref),t("সংরক্ষিত ছবি","Saved photo"),modifier=Modifier.fillMaxWidth().height(132.dp),
                contentScale=ContentScale.Fit,onError={error=true},onSuccess={error=false})
            Text(if(error)t("ফাইলের রসিদ আছে, কিন্তু ছবিটি এখন দেখানো যাচ্ছে না।","A receipt exists but the image cannot be displayed.") else t("নিশ্চিত সংযুক্তি ","Confirmed photo ")+l.digits((index+1).toString()))
            TextButton(enabled=!s.busy,onClick={vm.edit(s.draft.copy(photos=s.draft.photos-ref))},modifier=controls){Text(t("খসড়া থেকে সরান","Remove from draft"))}
        }}
    }}
}
