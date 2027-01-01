package com.zylod.wholesale.ui.wishlist

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import java.math.BigDecimal

internal fun decimals(n:Double?,l:ZylodLanguage)=n?.takeIf{it.isFinite()}?.let{l.digits(BigDecimal.valueOf(it).stripTrailingZeros().toPlainString())}?:l.choose("নথিভুক্ত নেই","Not recorded")
internal fun nativeShelfUnit(p:ShelfProduct,l:ZylodLanguage)=shelfPurchaseLabel(p.unit,p.purchasingUnit,p.bundleSize,l)
internal fun shelfPurchaseLabel(unit:String?,label:String?,bundle:Double?,l:ZylodLanguage):String{
 val raw=unit?:return l.choose("একক অনিশ্চিত","Unit unconfirmed")
 if(l!=ZylodLanguage.Bengali)return label?:raw
 val u=when(raw.lowercase()){ "pcs","piece","pieces"->"পিস";"kg"->"কেজি";"g","gram"->"গ্রাম";"l","liter","litre"->"লিটার";"set"->"সেট";"box"->"বাক্স";"dozen"->"ডজন";else->raw}
 return if((bundle?:0.0)>1)decimals(bundle,l)+" "+u+" / প্যাক"else u
}
private fun shelfName(k:String,l:ZylodLanguage)=when(k){"wishlist"->l.choose("পছন্দের তালিকা","Wishlist");"products"->l.choose("প্রিয় পণ্য","Favorite products");"suppliers"->l.choose("প্রিয় সরবরাহকারী","Favorite suppliers");"categories"->l.choose("প্রিয় ক্যাটাগরি","Favorite categories");else->l.choose("পরে কিনব","Saved for later")}
internal fun productTitle(p:ShelfProduct,l:ZylodLanguage)=p.name?:if(p.publication=="retired")l.choose("প্রত্যাহার করা পণ্য","Retired listing")else l.choose("প্রকাশিত নয়","Unpublished listing")
internal fun shelfQuote(p:ShelfProduct,l:ZylodLanguage):String{
 val q=p.minimumQuote?:return when(p.quoteState){"not_a_bdt_listing"->l.choose("টাকায় দর নেই","No BDT quote");"retired","not_approved"->l.choose("বর্তমান দর প্রযোজ্য নয়","No current offer");else->l.choose("ন্যূনতম পরিমাণে দর নিশ্চিত নয়","No confirmed quote at minimum")}
 return "৳"+decimals(q.low,l)+(if(q.low!=q.high)"–৳"+decimals(q.high,l)else "")+" / "+nativeShelfUnit(p,l)
}
@Composable private fun ShelfCard(row:ShelfRow,l:ZylodLanguage,tag:String,select:(()->Unit)?){
 val p=row.product;val cat=row.category
 Surface(Modifier.fillMaxWidth().testTag(tag).then(if(select==null)Modifier else Modifier.clickable(onClick=select)),shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
    Row(Modifier.padding(10.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
        val path=p?.image?:cat?.icon;val ctx=LocalContext.current
        val url=remember(path){when{path.isNullOrBlank()->null;path.startsWith("/")&&!path.startsWith("//")->ServerConfig.cached(ctx)?.trimEnd('/')?.plus(path);path.startsWith("https://")->path;else->null}}
        Box(Modifier.size(64.dp).clip(RoundedCornerShape(9.dp)).background(MaterialTheme.colorScheme.surfaceVariant),contentAlignment=Alignment.Center){
            if(url!=null)AsyncImage(model=url,contentDescription=null,modifier=Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
            else Icon(ZylodIcons.glyph(if(cat==null)"Inventory" else "GridView"),null,Modifier.size(23.dp),tint=MaterialTheme.colorScheme.onSurfaceVariant)}
        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(5.dp)){
           Text(if(p!=null)productTitle(p,l)else cat?.name?:l.choose("বন্ধ ক্যাটাগরি","Inactive category"),fontWeight=FontWeight.Bold)
           if(p!=null){p.supplier?.companyName?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
              Text(if(row.savedQuote!=null)"৳"+decimals(row.savedQuote.goods,l)+" · "+l.choose("সংরক্ষিত পরিমাণ","Saved quantity")else if(row.source=="saved_for_later")l.choose("সংরক্ষিত বিকল্পে দর নেই","Saved configuration not quotable") else shelfQuote(p,l),color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.SemiBold)
              p.moq?.let{Text(l.choose("ন্যূনতম ","MOQ ")+decimals(it,l)+" "+nativeShelfUnit(p,l),style=MaterialTheme.typography.bodySmall)}
           }else Text(l.choose("নিজে অনুসরণ করেছেন","Explicitly followed"),style=MaterialTheme.typography.bodySmall)}
    }
 }
}
private fun savedEntry(q:String):String?{
 if(q.isBlank())return null
 val raw=q.removePrefix("?");if(raw.split('&').size!=1 || raw.substringBefore('=')!="itemId")return ""
 return Uri.decode(raw.substringAfter('=',"")).takeIf{it.isNotBlank()&&it.length<=190} ?: ""
}
@Composable internal fun OwnerShelfScreen(page:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String=""){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val first=when(page){"wishlist"->"wishlist";"save-for-later"->"later";"favorite-suppliers","buyer-favorites"->"suppliers";"favorite-categories"->"categories";else->"products"}
 var kind by remember(page){mutableStateOf(first)};var panel by remember(page,kind,query){mutableStateOf("list")};val initial=remember(query){savedEntry(query)}
 val vm:OwnerShelfViewModel=viewModel(key="native-saved-register-"+page){OwnerShelfViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 val owner=s.owner?.takeIf{vm.live()&&s.kind==kind};val d=s.detail?.takeIf{it.ownerId==owner};val row=d?.row;val pending=s.pending?.takeIf{it.request.ownerId==owner};val receipt=s.receipt?.takeIf{it.ownerId==owner}
 val move:SavedMoveReviewViewModel=viewModel(key="saved-move-register-"+page+"-"+owner){SavedMoveReviewViewModel(ctx)}
 val ms by move.state.collectAsStateWithLifecycle()
 val sheet:ShelfWorksheetViewModel=viewModel(key="saved-worksheet-"+page+"-"+owner){ShelfWorksheetViewModel(ctx)};val ws by sheet.state.collectAsStateWithLifecycle()
 var confirming by remember(owner,kind){mutableStateOf(false)}
 DisposableEffect(owner,kind,sheet){if(owner!=null&&kind=="wishlist")sheet.attach(owner);onDispose{sheet.leave()}}
 LaunchedEffect(ws.frozen?.key){if(ws.frozen!=null&&owner==ws.owner&&kind=="wishlist")panel="bulk"}
 val inSheet=panel=="bulk" && kind=="wishlist" && sheet.live(owner)
 DisposableEffect(vm,kind,initial){
    val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    val listen=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){panel="list";vm.enter(kind,initial)}}
    auth.registerOnSharedPreferenceChangeListener(listen);cfg.registerOnSharedPreferenceChangeListener(listen);vm.enter(kind,initial)
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(listen);cfg.unregisterOnSharedPreferenceChangeListener(listen);vm.leave()}}
 LaunchedEffect(owner,kind){if(owner!=null&&kind=="later")move.resume()}
 LaunchedEffect(ms.visible,ms.receipt?.reviewKey){if(!ms.visible && ms.receipt!=null && kind=="later"){panel="list";vm.refresh()}}
 LaunchedEffect(pending?.key,receipt?.removedAt){if(pending!=null)panel="original"}
 LaunchedEffect(d?.row?.id){if(d!=null && pending==null)panel="detail"}
 if(ms.visible && owner!=null&&kind=="later")SavedMoveReviewPanel(ms,move){open("cart","")}
 val notice=s.notice?.takeIf{it.request.ownerId==owner&&kind=="categories"};val noticeAck=s.noticeReceipt?.takeIf{notice?.matches(it)==true}
 fun back(){when{
    inSheet->{when{ws.reading || ws.frozen!=null&&ws.reply==null->onBack?.invoke();ws.frozen!=null->{sheet.finish();panel="list";confirming=false}
        ws.source!=null->sheet.cancelSource();confirming->confirming=false;else->panel="list"}}

    notice!=null->{if(noticeAck!=null||s.noticeAbsent){panel="list";vm.closeNotice()}else onBack?.invoke()}

    receipt!=null->{panel="list";vm.finish()}
    pending!=null->onBack?.invoke()
    panel in setOf("remove","bulk","sort","notice-review")->{panel=if(d!=null)"detail"else"list"}
    s.selected!=null->{if(initial!=null)onBack?.invoke()else{panel="list";vm.list()}}
    else->onBack?.invoke()
 }}
 BackHandler(panel!="list"||s.selected!=null||pending!=null){back()}
 fun primary(){when{
    inSheet->{when{ws.reply!=null->{sheet.finish();confirming=false;panel="list"};ws.frozen!=null->if(ws.absent)sheet.send()else sheet.recover()
        ws.source!=null->sheet.reviewLine();confirming->sheet.send();ws.lines.isNotEmpty()->confirming=true;else->back()}}

    notice!=null->{if(noticeAck!=null||s.noticeAbsent){panel="list";vm.closeNotice()}else vm.recoverNotice()}
    panel=="notice-review"&&d!=null->vm.setNotice(d)
    s.problem=="login"->open("login","");receipt!=null->back();pending!=null&&s.refused->vm.finish()
    pending!=null&&panel!="remove"->vm.recover()
    panel=="remove"&&d!=null->vm.remove(d)
    panel=="bulk"->back()
    s.problem=="scope"||s.problem=="denied"->back()
    s.problem!=null->if(s.selected!=null&&s.owner!=null)vm.open(s.selected!!)else vm.enter(kind,initial)
    row?.product?.publication=="published"->open("product-detail","productId="+Uri.encode(row.product.productId))
    row?.category?.active==true->open("category-products","categoryId="+Uri.encode(row.category.id))
    d!=null->back();kind=="later"->open("cart","");else->vm.refresh()
 }}
 var start by remember(kind,owner,s.query,s.category){mutableIntStateOf(0)}
 LaunchedEffect(s.sort,s.query,s.total){val count=if(kind=="suppliers")s.shops.size else s.rows.size;if(start>=count)start=0}
 val shelfRoot=owner!=null&&panel=="list"&&s.selected==null&&pending==null&&notice==null&&s.problem==null&&kind in setOf("wishlist","products")
 val title=if(page=="favorites")t("প্রিয় তালিকা","Favorites")else shelfName(kind,l)
 val primaryLabel=when{inSheet->when{ws.reply!=null->t("তালিকায় ফিরুন","Return to wishlist");ws.frozen!=null->if(ws.absent)t("একই সিদ্ধান্ত আবার পাঠান","Send the exact original decision")else t("মূল রসিদ যাচাই","Read original")
        ws.source!=null->t("নির্বাচনে রাখুন","Keep reviewed line");confirming->t("নির্বাচিত পণ্য কার্টে নিন","Add the selected items to cart");ws.lines.isNotEmpty()->t("চূড়ান্ত পর্যালোচনা","Review selection");else->t("তালিকায় ফিরুন","Return to wishlist")}
    notice!=null&&noticeAck==null&&!s.noticeAbsent->t("মূল রসিদ যাচাই","Check original receipt")
    notice!=null->t("বর্তমান পছন্দ দেখুন","Read current choice");panel=="notice-review"->t("পছন্দটি নিশ্চিত করুন","Confirm this choice");s.problem=="login"->t("প্রবেশ করুন","Sign in");receipt!=null->t("তালিকায় ফিরুন","Return to list")
    pending!=null&&s.refused->t("তালিকা আবার পড়ুন","Read shelf again");pending!=null&&panel!="remove"->t("মূল রসিদ পড়ুন","Read original receipt")
    panel=="remove"->t("নিশ্চিতভাবে সরান","Confirm removal");panel=="bulk"->t("তালিকায় ফিরুন","Return to list")
    s.problem in setOf("scope","denied")->t("ফিরে যান","Go back");s.problem!=null->t("আবার পড়ুন","Read again")
    row?.product?.publication=="published"->t("পণ্যের বিস্তারিত","Product details");row?.category?.active==true->t("ক্যাটাগরির পণ্য","Category products");d!=null->t("ফিরে যান","Go back");kind=="later"->t("কার্টে ফিরুন","Return to cart");else->t("তালিকা নতুন করে পড়ুন","Refresh shelf")}
 key(kind,panel,s.selected){AuthReferenceFrame(title,::back,primaryLabel,::primary,pageFooter=if(shelfRoot)({com.zylod.wholesale.ui.nav.ShelfDestinationTabs(open)})else null,busy=s.busy||inSheet&&ws.reading,enabled=!inSheet||ws.source==null||ws.source?.line(owner.orEmpty(),ws.variant,ws.qty)!=null){
    when{
       inSheet->WorksheetPanel(ws,sheet,s.rows,s.next!=null,s.busy,{vm.refresh(more=true)},confirming,{confirming=it},{panel="list"})
       notice!=null->{Text(if(noticeAck!=null)t("বিজ্ঞপ্তি পছন্দের মূল রসিদ","Original notification choice")else t("আগের সিদ্ধান্ত যাচাই","Check previous choice"),Modifier.testTag(if(noticeAck!=null)"category-choice-original"else"category-choice-uncertain"),style=MaterialTheme.typography.titleLarge)
           if(noticeAck==null)s.noticeTrace?.let{Box(Modifier.size(1.dp).testTag("category-wire-"+it))}
           EvidenceCard{EvidenceFact(t("ক্যাটাগরি","Category"),notice.request.categoryId);EvidenceFact(t("অনুসরণ রেকর্ড","Follow record"),notice.request.itemId)
              noticeAck?.let{r->EvidenceFact(t("তখনকার পছন্দ","Choice at the time"),if(r.value)t("চালু","On")else t("বন্ধ","Off"));EvidenceFact(t("সংস্করণ","Revision"),l.digits(r.newRevision.toString()))}}
           Text(if(noticeAck!=null)t("এটি তখনকার পছন্দের রসিদ। কোনো বিজ্ঞপ্তি পাঠানো বা সরবরাহকারীর চ্যানেলে নিবন্ধন করা হয়নি।","This is the preference as recorded then. No notification was sent and no provider was enrolled.")
                else if(s.noticeAbsent)t("এই সিদ্ধান্তের মূল রসিদ পাওয়া যায়নি। কিছু না পাঠিয়ে বর্তমান পছন্দ আবার দেখুন।","No original receipt was found. Reopen the current choice without resubmitting.")else t("রসিদ পড়লে পছন্দ বদলাবে না।","Reading the receipt does not change the preference."))}
       panel=="notice-review"&&d!=null&&row?.category!=null->{Text(t("ক্যাটাগরির বিজ্ঞপ্তি পছন্দ","Category notification choice"),Modifier.testTag("category-choice-review"),style=MaterialTheme.typography.titleLarge)
           EvidenceCard{EvidenceFact(t("ক্যাটাগরি","Category"),row.category.name?:row.category.id);EvidenceFact(t("এখন","Current"),if(row.notifyOnNew==true)t("চালু","On")else t("বন্ধ","Off"))
                EvidenceFact(t("আপনার নতুন পছন্দ","Your proposed choice"),if(row.notifyOnNew==true)t("বন্ধ","Off")else t("চালু","On"))}
           Text(t("শুধু এই অনুসরণে নতুন পণ্যের পছন্দ বদলাবে। এটি ফোনে পুশ চালু করে না, কোনো বার্তা পাঠায় না।","Only the new-product preference on this follow changes. This does not enable device push or send a message."))}
       receipt!=null->{Text(t("সরানোর মূল রসিদ","Original removal receipt"),Modifier.testTag("saved-removal-original"),style=MaterialTheme.typography.titleLarge)
         EvidenceCard{EvidenceFact(t("সংরক্ষিত রেকর্ড","Saved row"),receipt.itemId);HorizontalDivider();EvidenceFact(t("পণ্য বা ক্যাটাগরি","Item"),receipt.entityId)}
         Text(t("শুধু এই তালিকা থেকে সরেছে। কার্ট বা অর্ডার বদলায়নি। পুনরায় সংরক্ষণ করলে সেটি আলাদা রেকর্ড।","Only this saved row was removed. The cart and orders did not change. Saving it again makes a separate record."))}
       pending!=null&&panel!="remove"->{Text(t("মূল অনুরোধ যাচাই","Check original removal"),Modifier.testTag("saved-removal-recovery"));Text(t("রসিদ পড়লে কিছু সরবে না।","Checking the receipt does not remove anything."))
         if(s.absent&&!s.refused)OutlinedButton(onClick={panel="remove";vm.reviewAgain()}){Text(t("ঠিক একই নির্বাচন আবার পর্যালোচনা","Review the exact same selection again"))}}
       s.problem!=null && (d==null || s.problem!="unknown")->Text(when(s.problem){"login"->t("নিজের সংরক্ষিত তালিকা দেখতে প্রবেশ করুন।","Sign in to view your saved items.");"denied","scope"->t("এই তালিকা বা লিংকটি প্রযোজ্য নয়।","This shelf or link is unavailable.")
           "missing"->t("নিজের নির্বাচিত রেকর্ডটি পাওয়া যায়নি।","Your selected record was not found.");"changed"->t("নির্বাচিত রেকর্ড বদলেছে। নতুন তথ্য না দেখে কিছু সরানো হবে না।","The selected row changed. Nothing else will be removed without a new review.")
           "throttled"->t("কিছুক্ষণ পরে আবার দেখুন।","Wait before trying again.");else->t("তালিকার বর্তমান তথ্য পড়া যায়নি।","Could not read the current shelf.")},Modifier.testTag("saved-shelf-problem"))
       d!=null&&row!=null&&panel=="remove"->{Text(t("তালিকা থেকে সরান","Remove from this shelf"),Modifier.testTag("saved-removal-review"),style=MaterialTheme.typography.titleLarge)
           EvidenceCard{EvidenceFact(t("পণ্য বা ক্যাটাগরি","Selected item"),row.product?.let{productTitle(it,l)}?:row.category?.name?:t("বন্ধ ক্যাটাগরি","Inactive category"));HorizontalDivider();EvidenceFact(t("সংরক্ষিত রেকর্ড","Saved row"),row.id)}
           Text(t("এই নির্দিষ্ট রেকর্ডটি আপনার তালিকা থেকে সরবে। কার্ট, স্টক বা অর্ডার বদলাবে না।","Only this selected saved row will be removed. Cart, stock and orders stay unchanged."))}
       d!=null&&row!=null->{Text(if(kind=="later")t("পরে কেনার পণ্যের বিস্তারিত","Saved-for-later details")else if(kind=="categories")t("অনুসরণ করা ক্যাটাগরি","Followed category")else t("পছন্দের পণ্যের বিস্তারিত","Saved product details"),Modifier.testTag("saved-detail-"+kind),style=MaterialTheme.typography.titleLarge)
           row.product?.let{p->if(kind=="wishlist"||kind=="products")SavedProductHero(p,l){panel="remove"}else ShelfCard(row,l,"saved-detail-card",null);EvidenceCard{EvidenceFact(t("সংরক্ষণ","Selection"),if(kind=="later")t("নির্দিষ্ট পণ্য ও পরিমাণ","Saved product and quantity")else t("শুধু পণ্য; বিকল্প বা পরিমাণ বাছা হয়নি","Listing only; no variant or quantity selected"))
               p.sku?.let{EvidenceFact(t("পণ্যের এসকেইউ","Listing SKU"),it)};p.supplier?.companyName?.let{EvidenceFact(t("সরবরাহকারী","Supplier"),it)}
               if(kind=="later"){EvidenceFact(t("সংরক্ষিত পরিমাণ","Saved quantity"),decimals(row.quantity,l));row.storedVariantId?.let{EvidenceFact(t("সংরক্ষিত বিকল্প","Saved option"),row.selectedVariantSku?:it)}
                  EvidenceFact(t("পণ্যমূল্য, পরিবহন ছাড়া","Goods before freight"),row.savedQuote?.let{"৳"+decimals(it.goods,l)}?:t("বর্তমান দর নেই","Not quotable"))}}
               if(kind=="later")OutlinedButton(onClick={move.open(SaveForLaterRowDto(id=row.id,userId=owner,productId=p.productId,variantId=row.storedVariantId,quantity=row.quantity))},
                  enabled=row.moveReviewAvailable==true,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("saved-move-review")){Text(t("কার্টে নেওয়ার আগে পর্যালোচনা","Review move to cart"))}
               row.note?.takeIf{it.isNotBlank()}?.let{Text(t("নিজের নোট","Your private note"),fontWeight=FontWeight.Bold);Text(it)}
           }
           if(kind=="categories"&&FrozenNotice.review(d)!=null)AccountRow(t("বিজ্ঞপ্তির পছন্দ বদলান","Change notification choice"),null,"Notifications","category-choice-open"){panel="notice-review"}
           row.category?.let{c->EvidenceCard{EvidenceFact(t("ক্যাটাগরি","Category"),c.name?:t("বন্ধ","Inactive"));EvidenceFact(t("নতুন পণ্যের বিজ্ঞপ্তি","New product notifications"),if(row.notifyOnNew==true)t("পছন্দ চালু","Preference on")else t("পছন্দ বন্ধ","Preference off"))}}
           AccountRow(t("তালিকা থেকে সরান","Remove from shelf"),null,"Delete","saved-open-remove"){panel="remove"}}
       owner!=null->{Text(when(kind){"later"->t("কার্ট থেকে সংরক্ষিত পণ্য","Products saved from cart");"wishlist"->t("পরে কেনার জন্য সংরক্ষিত পণ্য","Products saved for later");"products"->t("আপনার পছন্দের পণ্যগুলো","Your favorite products");else->shelfName(kind,l)},Modifier.testTag("saved-shelf-"+kind),style=MaterialTheme.typography.titleLarge)
           if(first in setOf("products","categories","suppliers"))Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
               listOf("products","suppliers","categories").forEach{v->FilterChip(selected=kind==v,onClick={kind=v},label={Text(shelfName(v,l))},modifier=Modifier.testTag("shelf-tab-"+v))}}
           s.total?.let{EvidenceFact(t("মোট সংরক্ষণ","Matching saved records"),l.digits(it.toString()))}
           if(kind in setOf("wishlist","products")){
               var phrase by remember(owner,kind,s.query){mutableStateOf(s.query)}
               OutlinedTextField(phrase,{if(it.length<=100&&!it.any(Char::isISOControl))phrase=it},Modifier.fillMaxWidth().testTag("shelf-search"),singleLine=true,
                   label={Text(t("নাম বা এসকেইউ দিয়ে খুঁজুন","Search saved name or SKU"))},
                   trailingIcon={IconButton(onClick={vm.enter(kind,query=phrase.trim(),category=s.category)},enabled=!s.busy,modifier=Modifier.testTag("shelf-run-search")){Icon(ZylodIcons.glyph("Search"),t("খুঁজুন","Search"))}})
               Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    FilterChip(selected=s.category==null,onClick={vm.enter(kind,query=s.query)},label={Text(t("সকল","All"))},modifier=Modifier.testTag("shelf-category-all"))
                    s.facets.forEachIndexed{idx,facet->FilterChip(selected=s.category==facet.categoryId,onClick={vm.enter(kind,query=s.query,category=facet.categoryId)},label={Text(facet.name+" · "+l.digits(facet.savedCount.toString()))},modifier=Modifier.testTag("shelf-category-"+idx))}
                    if(s.facetNext!=null||s.facetError)TextButton(onClick=vm::moreFacets,enabled=!s.busy){Text(if(s.facetError)t("ক্যাটাগরি আবার পড়ুন","Retry categories")else t("আরও ক্যাটাগরি","More categories"))}
               }
           }
           if(kind=="categories"&&s.hasNotice)AccountRow(t("বিজ্ঞপ্তি পছন্দের মূল রসিদ","Original notification choice"),null,"ReceiptLong","category-choice-last"){vm.recoverNotice()}
           if(kind=="later" && (ms.hasOriginal||ms.pending!=null))AccountRow(t("কার্টে নেওয়ার মূল রসিদ","Original cart move receipt"),null,"ReceiptLong","saved-last-move"){move.openOriginal()}
           if(kind=="wishlist")TextButton(onClick={confirming=false;panel="bulk"},modifier=Modifier.testTag("saved-open-bulk")){Icon(ZylodIcons.glyph("ShoppingCart"),null,Modifier.size(18.dp));Spacer(Modifier.width(6.dp));Text(t("একসঙ্গে কার্টে নেওয়ার পর্যালোচনা","Review group cart"))}
           if(kind=="wishlist")TextButton(onClick={open("wishlist-share","")},modifier=Modifier.testTag("saved-prepare-partner")){Text(t("শেয়ারের জন্য তালিকা বাছুন","Choose products for a shared list"))}
           if(kind=="suppliers"){
               var search by remember(owner){mutableStateOf(s.query)};var sort by remember(owner){mutableStateOf(s.sort)}
               OutlinedTextField(search,{if(it.length<=160)search=it},Modifier.fillMaxWidth(),label={Text(t("সরবরাহকারী বা জেলা","Supplier or district"))},singleLine=true)
               Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(5.dp)){listOf("recent","rating","listings").forEach{m->FilterChip(selected=sort==m,onClick={sort=m},label={Text(when(m){"recent"->t("সাম্প্রতিক","Recent");"rating"->t("রেটিং","Rating");else->t("পণ্য","Listings")})})}}
               OutlinedButton(onClick={vm.enter(kind,sort=sort,query=search.trim())}){Text(t("বাছাই প্রয়োগ","Apply filter"))}
               s.shops.drop(start).take(20).forEachIndexed{idx,x->AccountRow(x.name,if(x.available)listOf(x.district,x.city).filter{it.isNotBlank()}.joinToString(" · ")else t("দোকান অনুপলভ্য","Store unavailable"),"Storefront","followed-shop-"+idx){
                   if(x.available)open("supplier-storefront","supplierId="+Uri.encode(x.id))}}
           }else if(kind=="wishlist"||kind=="products")ShelfCatalogGrid(s.rows.drop(start).take(20),l){vm.open(it.id)}
           else s.rows.drop(start).take(20).forEachIndexed{idx,x->ShelfCard(x,l,"saved-shelf-row-"+idx){vm.open(x.id)}}
           if(s.total==0)Text(t("এই তালিকায় কোনো রেকর্ড নেই।","No records on this shelf."),Modifier.testTag("saved-empty"))
           val loaded=if(kind=="suppliers")s.shops.size else s.rows.size
           if(loaded>0)Text(l.digits((start+1).coerceAtMost(loaded).toString())+"–"+l.digits((start+20).coerceAtMost(loaded).toString()),style=MaterialTheme.typography.bodySmall)
           if(start>0)OutlinedButton(onClick={start=(start-20).coerceAtLeast(0)},modifier=Modifier.testTag("saved-shelf-prev")){Text(t("আগের পৃষ্ঠা","Previous page"))}
           if(start+20<loaded || s.next!=null)OutlinedButton(onClick={if(start+20<loaded)start+=20 else vm.refresh(true)},modifier=Modifier.testTag("saved-shelf-more"),enabled=!s.busy){Text(if(start+20<loaded)t("পরের পৃষ্ঠা","Next page")else t("আরও রেকর্ড পড়ুন","Read more records"))}
       }
    }
 }}
}
