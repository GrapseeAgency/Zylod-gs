package com.zylod.wholesale.ui.wishlist

import android.content.Context
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.Modifier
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
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.ApiClient
import kotlinx.coroutines.CancellationException
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

private fun grantStatus(v:String,l:ZylodLanguage)=when(v){"active"->l.choose("চালু","Active");"revoked"->l.choose("বাতিল","Revoked");"expired"->l.choose("মেয়াদ শেষ","Expired");else->l.choose("উৎস পাওয়া যায়নি","Source unavailable")}
private fun quoted(q:MinimumQuote?,l:ZylodLanguage)=q?.let{"৳"+decimals(it.low,l)+(if(it.high!=it.low)"–৳"+decimals(it.high,l)else "")+" / "+it.unit}?:l.choose("বর্তমান টাকা দর নেই","No current BDT quote")
@Composable internal fun PartnerSheetScreen(page:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val l=LocalZylodLanguage.current;val t=l::choose;val dates=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val context=LocalContext.current;val ctx=context.applicationContext
 val uri=remember(query){query.removePrefix("?").let{raw->Uri.parse("https://local.invalid/"+if(raw.isEmpty())""else"?"+raw)}}
 if(page=="shared-wishlist-detail"){PublicPartnerSheet(onBack,uri,open);return}
 val collection=uri.getQueryParameter("collectionId");val sheet=uri.getQueryParameter("sheetId");val source=uri.getQueryParameter("source")?:if(collection==null)"wishlist"else"collection"
 val valid=uri.queryParameterNames.all{it in setOf("collectionId","source","sheetId")&&uri.getQueryParameters(it).size==1}&&(page!="collection-shared"||collection!=null)
 val prep=page in setOf("wishlist-share","wishlist-share-page","collection-shared")&&sheet==null
 val vm:PartnerSheetViewModel=viewModel(key="native-partner-sheet-"+page){PartnerSheetViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 fun start(){vm.enter(if(valid)source else "invalid",collection,prep,sheet)}
 DisposableEffect(page,query){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k in setOf("auth_token","native_base_url"))start()};auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);start()
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 val live=s.owner!=null&&vm.live();val stage=if(live)s.stage else "gate";val f=s.frozen?.takeIf{live&&it.owner==s.owner};val receipt=s.receipt?.takeIf{f?.matches(it)==true};val p=s.preview?.takeIf{live&&s.proposal?.let{d->it.valid(d)}==true};val grant=s.selectedGrant?.takeIf{live}
 val originOK=s.host?.let{shareableOrigin(it,vm.localFixture)}!=null
 fun back(){if(!live||stage=="register"||f!=null&&receipt==null&&!s.absent||stage=="pick"&&prep||stage=="grant"&&sheet!=null)onBack?.invoke()else vm.back()}
 BackHandler(live&&stage!="register"){back()}
 val action=when{!live->if(s.issue=="login")t("প্রবেশ করুন","Sign in")else t("আবার পড়ুন","Read again")
    f!=null->if(receipt!=null||s.absent)t("লিংকের খাতায় ফিরুন","Return to links")else t("মূল রসিদ যাচাই","Read original receipt")
    p!=null->if(p.action=="revoke")t("লিংকটি বাতিল করুন","Revoke this link")else t("পঠনযোগ্য লিংক তৈরি করুন","Create read-only link")
    s.issue!=null->t("আবার পড়ুন","Read again");stage=="pick"->t("বাছাই পর্যালোচনা","Review selection");stage=="grant"->t("লিংকের খাতায় ফিরুন","Return to links");else->t("তালিকা শেয়ার","Prepare a shared list")}
 val perform:()->Unit={when{!live->if(s.issue=="login")open("login","")else start();f!=null->if(receipt!=null||s.absent)vm.finish()else vm.recover();p!=null->vm.file()
    s.issue!=null->when(stage){"pick"->vm.pick();"grant"->if(grant!=null)vm.list(grant.id)else vm.list();else->vm.list()}
    stage=="pick"->vm.preview();stage=="grant"->vm.list();else->vm.pick()}}
 var startAt by remember(stage,s.owner){mutableIntStateOf(0)};var jump by remember(stage,s.owner){mutableStateOf<Int?>(null)}
 val size=if(stage=="pick")s.choices.size else s.records.size
 LaunchedEffect(size,s.busy,jump){if(!s.busy){jump?.let{if(size>it)startAt=it;jump=null};if(startAt>=size)startAt=0}}
 fun copyLink(id:String){vm.withActiveLink(id){url->
    val clip=ClipData.newPlainText(t("ব্যক্তিগত শেয়ার লিংক","Private share link"),url)
    if(android.os.Build.VERSION.SDK_INT>=24)clip.description.extras=android.os.PersistableBundle().apply{putBoolean("android.content.extra.IS_SENSITIVE",true)}
    (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(clip)
 }}
 fun share(id:String){vm.withActiveLink(id){url->
    val intent=Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,url)
    context.startActivity(Intent.createChooser(intent,t("কোথায় শেয়ার করবেন","Choose where to share")))
 }}
 fun readPublic(id:String){vm.withActiveLink(id){url->PartnerInvitation.parse(url,vm.localFixture)?.let{invitation->
    open("shared-wishlist-detail","invitation="+OneTimePartnerLinks.put(invitation))}}}
 key(stage,grant?.id){AuthReferenceFrame(t("শেয়ার করা তালিকা","Shared lists"),::back,action,perform,busy=s.busy,enabled=stage!="pick"||s.issue!=null||s.selected.isNotEmpty()&&originOK){
   when{
    f!=null->{Text(if(receipt!=null)t("শেয়ারের মূল রসিদ","Original sharing receipt")else t("আগের সিদ্ধান্ত যাচাই","Check previous decision"),Modifier.testTag("partner-original"),style=MaterialTheme.typography.titleLarge)
       if(receipt!=null){ProfileFact(t("লিংক রেকর্ড","Link record"),receipt.sheetId);ProfileFact(t("তখনকার পণ্য","Products at issue"),l.digits(receipt.memberCountAtIssue.toString()))
           ProfileFact(t("বর্তমান অবস্থা","Current status"),grantStatus(receipt.currentStatus,l));Text(t("কোনো বার্তা পাঠানো হয়নি। প্রাপককে পাঠাতে হলে নিজে অ্যাপ বাছুন।","No message was sent. To send the link, choose a destination yourself."))
           if(receipt.action=="issue"&&receipt.currentStatus=="active"&&originOK){TextButton(onClick={readPublic(receipt.sheetId)},modifier=Modifier.testTag("partner-see-public")){Text(t("প্রাপকের মতো দেখুন","View as recipient"))};TextButton(onClick={copyLink(receipt.sheetId)},modifier=Modifier.testTag("partner-copy-link")){Text(t("লিংক কপি করুন","Copy link"))};OutlinedButton(onClick={share(receipt.sheetId)},modifier=Modifier.testTag("partner-chooser")){Text(t("শেয়ার করার মাধ্যম বাছুন","Choose a sharing app"))}}
       }else Text(if(s.absent)t("মূল রসিদ পাওয়া যায়নি। নতুন সিদ্ধান্তের আগে আবার বাছুন।","No original receipt was found. Review again before making a new change.")else t("শুধু পুরনো রসিদ পড়া হবে। নতুন লিংক বা বার্তা তৈরি হবে না।","Only the original receipt will be read; no new link or message is created."))
       if(s.issue=="inactive")Text(t("লিংক এখন আর চালু নয়।","The link is no longer active."))}
    !live||s.issue!=null->{if(!s.busy)Text(when(s.issue){"login"->t("নিজের শেয়ার দেখতে প্রবেশ করুন।","Sign in to manage your links.");"missing","scope","denied"->t("নির্দিষ্ট তালিকা পাওয়া যায়নি।","The selected list was not available.");"inactive"->t("লিংক এখন আর চালু নয়।","The link is no longer active.");"changed"->t("পণ্য বা শেয়ারের তথ্য বদলেছে। আবার পর্যালোচনা করুন।","Selected products or sharing terms changed. Review again.");else->t("শেয়ারের তথ্য যাচাই করা যায়নি।","Sharing details could not be verified.")},Modifier.testTag("partner-gate"))}
    p!=null->{Text(if(p.action=="revoke")t("লিংক বাতিল","Revoke link")else t("শেয়ারের আগে পর্যালোচনা","Review before sharing"),Modifier.testTag("partner-preview"),style=MaterialTheme.typography.titleLarge)
       if(p.action=="revoke"){ProfileFact(t("নির্বাচিত লিংক","Selected link"),p.sheet?.id.orEmpty());Text(t("বাতিল হলে পুরোনো লিংক দিয়ে পরেরবার তালিকা খোলা যাবে না। অন্য লিংক বদলাবে না।","Revoking this link stops future access through it. Other links stay unchanged."))}
       else{ProfileFact(t("কারা দেখতে পারবেন","Audience"),t("লিংক পেয়েছেন এমন যে কেউ","Anyone with the link"));ProfileFact(t("মূল্য","Prices"),if(p.showPrices==true)t("দেখানো হবে","Shown")else t("গোপন","Hidden"));ProfileFact(t("মেয়াদ (দিন)","Days"),l.digits(p.days.toString()))
           p.rows.forEach{item->Text(item.name,fontWeight=FontWeight.Bold);if(p.showPrices==true)Text(quoted(item.minimumQuote,l))}
           Text(t("শুধু বাছা প্রকাশিত পণ্য পড়তে পারবেন। ব্যক্তিগত নোট, অ্যাকাউন্ট বা কার্ট শেয়ার হবে না।","Only selected public products are readable. Private notes, accounts and carts are not shared."))}
       TextButton(onClick=vm::back,modifier=Modifier.testTag("partner-cancel-review")){Text(t("বাতিল","Cancel"))}}
    stage=="pick"->{Text(t("শেয়ারের জন্য পণ্য বাছুন","Choose products to share"),Modifier.testTag("partner-picker"),style=MaterialTheme.typography.titleLarge)
       s.folderName?.let{ProfileFact(t("সংগ্রহ","Collection"),it)};Text(t("বাছাই: ","Selected: ")+l.digits(s.selected.size.toString()),Modifier.testTag("partner-selected-count"))
       if(!originOK)Text(t("এই সার্ভারের জন্য যাচাই করা শেয়ার ঠিকানা নেই। নতুন লিংক তৈরি করা যাবে না।","This server has no verified share origin. A new link cannot be issued."))
       Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){listOf(1,7,30).forEach{d->FilterChip(selected=s.days==d,onClick={vm.policy(d,s.prices)},label={Text(l.digits(d.toString())+t(" দিন"," days"))},modifier=Modifier.testTag("partner-days-"+d))}}
       Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Text(t("মূল্য দেখান","Show prices"),Modifier.weight(1f));Switch(checked=s.prices,onCheckedChange={vm.policy(s.days,it)},modifier=Modifier.testTag("partner-prices"))}
       s.choices.drop(startAt).take(20).forEachIndexed{i,x->OutlinedButton(onClick={vm.choose(x)},enabled=x.product.publication=="published",modifier=Modifier.fillMaxWidth().testTag("partner-choice-"+i)){
           Text((if(x.id in s.selected)"✓ "else "")+productTitle(x.product,l))}}
       Text(t("কোনো প্রাপক নির্বাচন বা বার্তা পাঠানো হয়নি।","No recipient is selected and no message is sent."))}
    stage=="grant"&&grant!=null->{Text(t("নির্বাচিত শেয়ার লিংক","Selected shared link"),Modifier.testTag("partner-grant"),style=MaterialTheme.typography.titleLarge)
       ProfileFact(t("পরিচয়","Record"),grant.id);ProfileFact(t("অবস্থা","Status"),grantStatus(grant.status,l));ProfileFact(t("মেয়াদ শেষ (ঢাকা)","Expires (Dhaka)"),dates.orderDate(grant.expiresAt)?:t("অজানা","Unconfirmed"))
       ProfileFact(t("মূল্য","Prices"),if(grant.showPrices)t("দেখানো হয়","Shown")else t("গোপন","Hidden"));if(grant.status=="active"){
           if(originOK){TextButton(onClick={readPublic(grant.id)},modifier=Modifier.testTag("partner-see-public")){Text(t("প্রাপকের মতো দেখুন","View as recipient"))}
           TextButton(onClick={copyLink(grant.id)},modifier=Modifier.testTag("partner-copy-link")){Text(t("লিংক কপি করুন","Copy link"))};OutlinedButton(onClick={share(grant.id)},modifier=Modifier.testTag("partner-chooser")){Text(t("শেয়ার করার মাধ্যম বাছুন","Choose sharing app"))}}
           AccountRow(t("লিংক বাতিলের পর্যালোচনা","Review revoking this link"),null,"Delete","partner-revoke"){vm.preview(true)}}}
    else->{Text(t("আপনার শেয়ার করা তালিকা","Your shared lists"),Modifier.testTag("partner-register"),style=MaterialTheme.typography.titleLarge)
       if(s.records.isEmpty()&&!s.busy)Text(t("আপনার কোনো লিংক নেই।","You have no links."))
       s.records.drop(startAt).take(20).forEachIndexed{i,x->AccountRow(grantStatus(x.status,l)+" · "+l.digits(x.memberCountAtIssue.toString())+t(" পণ্য"," products"),dates.orderDate(x.expiresAt),"Share","partner-row-"+i){vm.list(x.id)}}
       if(s.last)TextButton(onClick={vm.recover(true)}){Text(t("আগের মূল রসিদ","Previous original receipt"))}}
   }
   if(live&&stage in setOf("pick","register"))Row{
       if(startAt>0)TextButton(onClick={startAt=(startAt-20).coerceAtLeast(0)}){Text(t("আগের","Previous"))}
       if(startAt+20<size)TextButton(onClick={startAt+=20}){Text(t("পরের","Next"))}
       else if(s.next!=null)TextButton(onClick={jump=startAt+20;if(stage=="pick")vm.pick(true)else vm.list(more=true)}){Text(t("আরও রেকর্ড","More records"))}}
 }}
}
@Composable private fun PublicPartnerSheet(back:(()->Unit)?,uri:Uri,open:(String,String)->Unit){
 val l=LocalZylodLanguage.current;val t=l::choose;val id=uri.getQueryParameter("invitation")
 val invitation=remember(id){if(uri.queryParameterNames==setOf("invitation")&&uri.getQueryParameters("invitation").size==1)OneTimePartnerLinks.take(id)else null}
 val ctx=LocalContext.current
 val qa=partnerFixtureEnabled(com.zylod.wholesale.BuildConfig.DEBUG,com.zylod.wholesale.BuildConfig.SERVER_ENDPOINTS.toList())
 val sameOrigin=invitation!=null&&shareableOrigin(ServerConfig.cached(ctx),qa)==invitation.origin
 val media=remember{coil.ImageLoader.Builder(ctx.applicationContext).okHttpClient{OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).build()}.build()}
 DisposableEffect(media){onDispose{media.shutdown()}}
 var tries by remember(id){mutableIntStateOf(0)};var busy by remember(id){mutableStateOf(true)};var catalog by remember(id){mutableStateOf<PublicPartnerCatalog?>(null)}
 LaunchedEffect(invitation,tries){busy=true;catalog=null;try{if(invitation!=null){
    // No cookies, bearer header, request logging, redirects, private owner transport, raw token URL or external CDN fetch.
    val w=Retrofit.Builder().baseUrl(invitation.origin+"/").client(OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).build())
      .addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build().create(PublicPartnerApi::class.java)
    val r=w.read(PublicSheetToken(invitation.secret));catalog=r.body()?.takeIf{r.isSuccessful&&it.success&&it.data.valid()}?.data
 }}catch(e:CancellationException){throw e}catch(_:Exception){}finally{busy=false}}
 AuthReferenceFrame(t("শেয়ার তালিকা দেখা","View shared list"),back,t("আবার পড়ুন","Read again"),{tries++},busy=busy,enabled=invitation!=null){
    val p=catalog;if(p==null){if(!busy)Text(t("পুরো সক্রিয় আমন্ত্রণটি আবার খুলুন। মেয়াদোত্তীর্ণ, বাতিল বা অজানা লিংক দিয়ে তথ্য দেখানো হয় না।","Reopen the full active invitation. Expired, revoked or unknown links do not reveal a list."),Modifier.testTag("partner-public-unavailable"))}
    else{Text(t("শুধু পড়ার তালিকা","Read-only list"),Modifier.testTag("partner-public"),style=MaterialTheme.typography.titleLarge);Text(t("মেয়াদ (ঢাকা): ","Expires (Dhaka): ")+(StatementLabels(l==ZylodLanguage.Bengali).orderDate(p.expiresAt)?:t("অজানা","Unconfirmed")))
       if(!p.showPrices)Text(t("প্রেরক মূল্য গোপন রেখেছেন।","The sender hid prices."))
       if(p.items.isEmpty())Text(t("বর্তমানে দেখানোর মতো বাছা প্রকাশিত পণ্য নেই।","No selected public products are currently available."))
       BoxWithConstraints(Modifier.fillMaxWidth()){
          val cols=if(maxWidth<260.dp||LocalDensity.current.fontScale>=1.6f)1 else if(maxWidth>=640.dp)3 else 2
          Column(verticalArrangement=Arrangement.spacedBy(8.dp)){p.items.chunked(cols).forEachIndexed{line,chunk->
             Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
               chunk.forEachIndexed{column,x->val index=line*cols+column
                  OutlinedCard(Modifier.weight(1f).testTag("partner-public-row-"+index)){Column(Modifier.padding(9.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){
                     val image=invitation?.let{partnerMediaUrl(it.origin,x.image,qa)}
                     if(image!=null)coil.compose.AsyncImage(model=image,imageLoader=media,contentDescription=x.name,contentScale=ContentScale.Crop,modifier=Modifier.fillMaxWidth().aspectRatio(1.3f))
                     Text(x.name,fontWeight=FontWeight.Bold);if(p.showPrices)Text(quoted(x.minimumQuote,l))
                     x.moq?.let{Text(t("ন্যূনতম ","Minimum ")+decimals(it,l)+" "+x.purchasingUnit.orEmpty())}
                     if(sameOrigin)TextButton(onClick={open("product-detail","productId="+Uri.encode(x.productId))},modifier=Modifier.testTag("partner-open-product-"+index)){Text(t("পণ্য দেখুন","View product"))}
                  }}
               };repeat(cols-chunk.size){Spacer(Modifier.weight(1f))}
             }
          }}
       }}
 }
}
