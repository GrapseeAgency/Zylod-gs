package com.zylod.wholesale.ui.pdp

import android.content.Intent
import android.net.Uri
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ProductDetailDto
import com.zylod.wholesale.data.api.PdpVideoDto
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

private sealed interface MediaRouteState {
    data object Loading: MediaRouteState
    data object Missing: MediaRouteState
    data object Unselected: MediaRouteState
    data object Failed: MediaRouteState
    data class Ready(val product: ProductDetailDto, val base:String): MediaRouteState
}

/** Dedicated quick-view route from 021-05. Identifies one real listing, not
 * an unrelated catalog grid. No playback starts without a user action. */
@Composable
internal fun ProductMediaRoute(productId: String, onBack: ()->Unit, onBrowse: ()->Unit) {
    val context = LocalContext.current.applicationContext
    var retry by remember(productId) { mutableIntStateOf(0) }
    key(productId,retry) {
        val state by produceState<MediaRouteState>(if(productId.isBlank()) MediaRouteState.Unselected else MediaRouteState.Loading,productId,retry) {
            if(productId.isNotBlank()) try {
                val base=ServerConfig.resolve(context)
                val response=ApiClient.productDetailApi(base).product(productId)
                val product=response.body()?.takeIf{response.isSuccessful && it.success}?.data
                value=when {
                    response.code() in setOf(404,410) -> MediaRouteState.Missing
                    product!=null && (product.id==productId || product.slug==productId) && product.isActive && product.isApproved -> MediaRouteState.Ready(product,base)
                    else -> MediaRouteState.Failed
                }
            } catch(e:CancellationException){throw e}
            catch(_:Exception){value=MediaRouteState.Failed}
        }
        val unselected=state==MediaRouteState.Unselected
        PdpPanelFrame("design-021-05-media", zText("ভিডিও ও মিডিয়া","Video and media"),
            if(unselected) zText("সব পণ্য দেখুন","Browse products") else if(state==MediaRouteState.Failed) zText("আবার চেষ্টা করুন","Retry") else zText("ফিরে যান","Go back"),
            onBack,onAction={when(state){MediaRouteState.Unselected->onBrowse();MediaRouteState.Failed->retry++;else->onBack()}}) {
            when(val s=state) {
                MediaRouteState.Loading -> Box(Modifier.fillMaxWidth().heightIn(min=120.dp),contentAlignment=Alignment.Center) { CircularProgressIndicator() }
                MediaRouteState.Unselected -> Text(zText("কোনো পণ্য নির্বাচন করা হয়নি।","No product selected."))
                MediaRouteState.Missing -> Text(zText("পণ্যটি এখন পাওয়া যাচ্ছে না।","This listing is no longer available."))
                MediaRouteState.Failed -> Text(zText("পণ্যের মিডিয়া লোড করা যায়নি। সংযোগ যাচাই করে আবার চেষ্টা করুন।","Could not load this product's media. Reconnect and retry."))
                is MediaRouteState.Ready -> ProductMediaContent(s.product,s.base)
            }
        }
    }
}

@Composable
private fun ProductMediaContent(product:ProductDetailDto,base:String) {
    val images=product.galleryImages
    var selected by remember(product.id){mutableIntStateOf(0)}
    val lang=LocalZylodLanguage.current
    if(images.isNotEmpty()) {
        val index=selected.coerceIn(0,images.lastIndex)
        key(index,images[index]) { ZoomableProductImage(productMediaUrl(images[index],base),product.name) }
        if(images.size>1) LazyRow(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            itemsIndexed(images){i,raw ->
                OutlinedCard(Modifier.size(56.dp).selectable(selected=i==index,role=Role.RadioButton,onClick={selected=i})){
                    AsyncImage(model=productMediaUrl(raw,base),contentDescription=zText("ছবি ","Image ")+lang.digits((i+1).toString()),
                        contentScale=ContentScale.Fit,modifier=Modifier.fillMaxSize().padding(4.dp))
                }
            }
        }
    } else Text(zText("পণ্যের ছবি দেওয়া হয়নি।","No product images are supplied."))
    PdpPanelCard {
        PdpPanelRow(zText("পণ্য","Product"),product.name,"pdp-videos-product")
        HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
        PdpPanelRow(zText("ভিডিও","Video"),if(product.videos.isEmpty()) zText("ভিডিও নেই","No video") else
            lang.digits(product.videos.size.toString()),"pdp-videos-count")
    }
    // Keep exactly server order. External webpage links cannot be rendered
    // as videos; show an explicit source control instead of a black player.
    product.videos.forEach { video -> key(video.id) { ProductVideoCard(video,base) } }
}

@Composable
private fun ProductVideoCard(video:PdpVideoDto,base:String) {
    val context=LocalContext.current
    val url=productMediaUrl(video.videoUrl,base)
    val direct=url?.let(::directProductVideo)==true
    var played by remember(video.id,url) { mutableStateOf(false) }
    var failed by remember(video.id,url) { mutableStateOf(false) }
    var sourceError by remember(video.id,url) { mutableStateOf(false) }
    OutlinedCard(Modifier.fillMaxWidth().testTag("pdp-video-"+video.id)) {
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text(video.title?.takeIf(String::isNotBlank)?:zText("পণ্যের ভিডিও","Product video"),fontSize=15.sp,fontWeight=FontWeight.Bold)
            if(played && direct && url!=null && !failed) {
                NativeProductVideo(url,onFailed={failed=true},onClose={played=false})
            } else {
                productMediaUrl(video.thumbnailUrl,base)?.let { thumbnail ->
                    AsyncImage(model=thumbnail,contentDescription=null,contentScale=ContentScale.Fit,
                        modifier=Modifier.fillMaxWidth().aspectRatio(16f/9f).clip(RoundedCornerShape(10.dp)))
                }
                if(url==null) Text(zText("ভিডিওর ঠিকানা পাওয়া যায়নি।","Video source is unavailable."),color=MaterialTheme.colorScheme.error)
                else if(failed || !direct) {
                    Text(if(failed) zText("ভিডিওটি চালানো যায়নি।","The video could not be played.") else
                        zText("এটি সরাসরি ভিডিও ফাইল নয়।","This is not a direct video file."))
                    OutlinedButton(onClick={
                        try{context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(url)));sourceError=false}
                        catch(_:Exception){sourceError=true}
                    },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("pdp-video-source-"+video.id)) {
                        Text(zText("ভিডিওর উৎস খুলুন","Open video source"))
                    }
                    if(failed && direct) TextButton(onClick={failed=false;played=false}){Text(zText("আবার চেষ্টা করুন","Retry"))}
                } else Button(onClick={played=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)
                    .testTag("pdp-video-play-"+video.id)){Text(zText("ভিডিও চালান","Play video"))}
                if(sourceError) Text(zText("ভিডিওর উৎস খোলা যায়নি।","Could not open the video source."),color=MaterialTheme.colorScheme.error)
            }
        }
    }
}

/** A real Android player is only created after Play. Stop on route disposal
 * and pause when the Activity leaves the foreground; do not auto-resume. */
@Composable
private fun NativeProductVideo(url:String,onFailed:()->Unit,onClose:()->Unit) {
    val life=LocalLifecycleOwner.current.lifecycle
    var player:VideoView? by remember(url){mutableStateOf(null)}
    var started by remember(url){mutableStateOf(false)}
    var completed by remember(url){mutableStateOf(false)}
    val currentFailure by rememberUpdatedState(onFailed)
    DisposableEffect(life,player){
        val view=player
        val observer=LifecycleEventObserver{_,event->if(event==Lifecycle.Event.ON_STOP) view?.pause()}
        life.addObserver(observer)
        onDispose{life.removeObserver(observer)}
    }
    DisposableEffect(url){
        onDispose{player?.stopPlayback()}
    }
    LaunchedEffect(player){
        val view=player?:return@LaunchedEffect
        while(!started && !completed){
            if(view.isPlaying && view.currentPosition>0)started=true
            else delay(100)
        }
    }
    AndroidView(factory={ctx->
        VideoView(ctx).apply{
            player=this
            val controller=MediaController(ctx).also{it.setAnchorView(this)}
            setMediaController(controller)
            setOnPreparedListener{if(life.currentState.isAtLeast(Lifecycle.State.STARTED))start()}
            setOnCompletionListener{completed=true}
            setOnErrorListener{_,_,_->currentFailure();true}
            setVideoURI(Uri.parse(url))
        }
    },modifier=Modifier.fillMaxWidth().aspectRatio(16f/9f).testTag("pdp-native-video-player"))
    if(started||completed)Text(if(completed) zText("ভিডিও শেষ","Video finished") else zText("ভিডিও চলছে","Video playing"),
        modifier=Modifier.testTag("pdp-video-playback-evidence"))
    OutlinedButton(onClick=onClose,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("pdp-video-close")){
        Text(zText("ভিডিও বন্ধ করুন","Close video"))
    }
}
