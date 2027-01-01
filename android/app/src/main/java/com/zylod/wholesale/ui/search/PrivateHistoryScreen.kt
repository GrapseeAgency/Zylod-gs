package com.zylod.wholesale.ui.search

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.catalog.parseCatalogQuery
import com.zylod.wholesale.ui.finance.StatementLabels
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import com.zylod.wholesale.ui.wishlist.shelfPurchaseLabel
import com.zylod.wholesale.ui.wishlist.ListingImage
import com.zylod.wholesale.ui.nav.ShelfDestinationTabs
import kotlinx.serialization.json.*
import java.math.BigDecimal

private fun typeName(type:String,l:ZylodLanguage)=when(type){
 "text"->l.choose("লিখিত","Typed");"voice"->l.choose("কণ্ঠ","Voice");"image"->l.choose("ছবি","Image");"qr"->l.choose("কিউআর","QR");"barcode"->l.choose("বারকোড","Barcode");else->l.choose("সব ধরন","All types")
}
private fun historyNumber(n:Double?,l:ZylodLanguage)=n?.takeIf(Double::isFinite)?.let{l.digits(BigDecimal.valueOf(it).stripTrailingZeros().toPlainString())}?:l.choose("অজানা","Unknown")
private fun historyQuote(p:ViewedProduct,l:ZylodLanguage):String{
 val v=p.purchaseTerms?:return l.choose("বর্তমান দর নিশ্চিত নয়","Current quote unavailable")
 if(!v.available||p.currency!="BDT")return l.choose("এই ক্রয় এককে যাচাই করা টাকা দর নেই","No current BDT quote for this purchasing unit")
 val price="৳"+historyNumber(v.min,l)+(if(v.max!=v.min)"–৳"+historyNumber(v.max,l)else"")
 return price+" / "+shelfPurchaseLabel(p.unit,null,p.bundleSize,l)+" · "+l.choose("সর্বনিম্ন ","minimum ")+historyNumber(p.moq,l)
}
@Composable internal fun AccountHistoryScreen(kind:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String=""){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val labels=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val uri=remember(query){query.removePrefix("?").let{raw->Uri.parse("https://history.invalid/"+if(raw.isEmpty())""else"?"+raw)}}
 val invalid=uri.queryParameterNames.any{it !in setOf("itemId","type","review")||uri.getQueryParameters(it).size!=1}||uri.getQueryParameter("review")?.let{it!="all"}==true
 val first=uri.getQueryParameter("itemId");val type=uri.getQueryParameter("type");val wanted=if(invalid)"invalid"else kind
 val vm:PrivateHistoryViewModel=viewModel(key="private-history-"+kind){PrivateHistoryViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 fun start(){vm.enter(wanted,first,uri.getQueryParameter("review")=="all",type)}
 DisposableEffect(kind,query){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")start()}
    auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);start()
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 val guest=s.guest&&SessionManager.token()==null;val owner=s.owner?.takeIf{vm.live()&&s.kind==kind};val frozen=s.frozen?.takeIf{it.input.ownerId==owner};val prev=s.preview?.takeIf{it.ownerId==owner}
 val receipt=s.receipt?.takeIf{frozen?.matches(it)==true};val view=s.view?.takeIf{owner!=null};val record=s.search?.takeIf{it.userId==owner}
 var edited by remember(s.selected,owner,record?.query){mutableStateOf(record?.query.orEmpty())}
 var startAt by remember(kind,owner,s.type,s.period){mutableIntStateOf(0)};var jump by remember(kind,owner,s.type){mutableStateOf<Int?>(null)}
 val rows=if(kind=="search")s.queries.size else s.views.size
 LaunchedEffect(rows,s.busy,jump){val at=jump;if(at!=null&&!s.busy){if(rows>at)startAt=at;jump=null};if(startAt>=rows)startAt=0}
 fun back(){when{frozen!=null&&receipt==null&&!s.absent->onBack?.invoke();frozen!=null||prev!=null||s.guestReview!=null||s.guestCleared!=null->vm.back()
     s.selected!=null&&first==null->vm.back();else->onBack?.invoke()}}
 BackHandler(frozen!=null||prev!=null||s.selected!=null||s.guestReview!=null||s.guestCleared!=null){back()}
 val searchRoute=if(record!=null)replayParameters(record.filters,edited)?.takeIf{parseCatalogQuery(it,false).valid}else null
 val title=if(kind=="search")t("সম্প্রতি খোঁজা","Recent searches")else t("সম্প্রতি দেখা","Recently viewed")
 val action=when{frozen!=null->if(receipt!=null||s.absent)t("ইতিহাসে ফিরুন","Return to history")else t("মূল রসিদ যাচাই","Read original receipt")
    prev!=null||guest&&s.guestReview!=null->t("নিশ্চিতভাবে মুছুন","Confirm removal");guest&&s.guestCleared!=null->t("ইতিহাসে ফিরুন","Return to history")
    s.problem=="login"||guest&&s.local.isEmpty()->t("প্রবেশ করুন","Sign in");record!=null->t("এই অনুসন্ধান চালান","Run this search");view!=null->t("পণ্য দেখুন","Open product")
    s.problem!=null->t("আবার পড়ুন","Read again");guest->t("অ্যাকাউন্টে প্রবেশ","Sign in to account");else->t("আবার পড়ুন","Refresh history")}
 val perform:()->Unit={when{frozen!=null->if(receipt!=null||s.absent)vm.finish()else vm.original()
    prev!=null||guest&&s.guestReview!=null->vm.confirm();guest&&s.guestCleared!=null->vm.back()
    s.problem=="login"||guest->open("login","");record!=null->{if(searchRoute!=null)open("product-list",searchRoute)}
    view!=null->open("product-detail","productId="+encodedHistory(view.product.id));owner!=null->vm.read(s.selected);else->start()}}
 val stage=when{frozen!=null->"original";prev!=null||guest&&s.guestReview!=null->"clear";record!=null||view!=null->"detail";else->"list"}
 key(kind,stage,s.selected){AuthReferenceFrame(title,::back,action,perform,pageFooter=if(kind=="viewed"&&owner!=null&&stage=="list"&&s.problem==null)({ShelfDestinationTabs(open)})else null,enabled=(prev==null||prev.canClear)&&(s.guestReview==null||s.guestReview.orEmpty().isNotEmpty())&&(record==null||prev!=null||frozen!=null||searchRoute!=null),busy=s.busy){
    when{
       frozen!=null->{Text(if(receipt!=null)t("মুছে ফেলার মূল রসিদ","Original removal receipt")else t("আগের অনুরোধ যাচাই","Previous removal"),Modifier.testTag(if(receipt!=null)"history-original"else if(s.absent)"history-original-absent"else "history-original-unresolved"),style=MaterialTheme.typography.titleLarge)
          if(receipt==null&&s.wireOutcome!=null)Text(when(s.wireOutcome){
               "post409"->t("পর্যালোচনার পর ইতিহাস বদলেছে।","History changed after review.")
               "post401","post403"->t("এই হিসাবে অনুমতি নিশ্চিত করা যায়নি।","Account permission could not be confirmed.")
               "post429"->t("অনুরোধের সীমা প্রযোজ্য।","Request limit reached.")
               else->t("মুছে ফেলার নিশ্চয়তা মেলেনি।","Removal was not acknowledged.")
          },Modifier.testTag("history-wire-"+s.wireOutcome))
          if(receipt!=null){ProfileFact(t("তখন মোছা রেকর্ড","Records removed then"),l.digits(receipt.removedCount.toString()));ProfileFact(t("পরিসর","Scope"),if(receipt.scope=="one")t("একটি রেকর্ড","One record")else t("নিজের সম্পূর্ণ খাতা","Your entire register"))
             Text(t("এই রসিদে অনুসন্ধানের শব্দ নেই। পরে যোগ হওয়া রেকর্ড মোছা হয় না। অন্য অ্যাকাউন্ট বা প্রকাশ্য তথ্য বদলায়নি।","The receipt contains no search phrase. It does not remove later records or change public data or other accounts."))}
          else Text(if(s.absent)t("এই চাবিতে মূল রসিদ নেই। বর্তমান তথ্য আবার দেখে সিদ্ধান্ত নিন।","No original receipt was found. Review the current selection again.")else t("শুধু রসিদ পড়া হবে, কোনো তথ্য মোছা হবে না।","Only the original receipt will be read. Nothing will be deleted."))}
       prev!=null||guest&&s.guestReview!=null->{Text(if(kind=="search")t("অনুসন্ধান মুছুন","Remove searches")else t("দেখার ইতিহাস মুছুন","Remove viewing history"),Modifier.testTag("history-clear-review"),style=MaterialTheme.typography.titleLarge)
          ProfileFact(t("রেকর্ড","Records"),l.digits((prev?.recordCount?:s.guestReview.orEmpty().size).toString()))
          Text(if(guest)t("শুধু এই ডিভাইসের অতিথি তালিকা।","Only the guest list on this device.")
             else if(prev?.scope=="all")t("সব ধরনের নিজের সব রেকর্ড অন্তর্ভুক্ত, এমনকি বর্তমান তালিকায় না দেখা রেকর্ডও। অন্য অ্যাকাউন্ট, পণ্য বা অর্ডার বদলাবে না।","This includes all types in your history, even records not shown by the current filter. Other accounts, products and orders are unchanged.")
             else t("শুধু নির্বাচিত রেকর্ডটি সরবে। একই শব্দের অন্য ধরন বা একই পণ্যের অন্য রেকর্ড সরবে না।","Only this exact row is removed, not another record with the same words or product."))
          TextButton(onClick=vm::back){Text(t("বাতিল","Cancel"))}}
       guest&&s.guestCleared!=null->{Text(t("ডিভাইস থেকে সরানো হয়েছে","Removed from this device"),Modifier.testTag("guest-history-removed"));ProfileFact(t("রেকর্ড","Records"),l.digits(s.guestCleared.toString()))}
       s.problem!=null->{Text(when(s.problem){"login"->t("নিজের অ্যাকাউন্টের ইতিহাস দেখতে প্রবেশ করুন।","Sign in to view your account history.");"missing"->t("এই রেকর্ডটি নেই বা আর প্রকাশিত নয়।","This record is missing or no longer public.")
          "scope","denied"->t("এই ইতিহাসের অনুমতি বা পরিসর মেলেনি।","This history or scope is not available.");"changed"->t("তালিকা বদলেছে। আবার পর্যালোচনা করুন।","The list changed. Review again.");"limited"->t("কিছুক্ষণ পরে আবার পড়ুন।","Wait before trying again.");else->t("ইতিহাস যাচাই করা যায়নি। পুরোনো ব্যক্তিগত তথ্য দেখানো হচ্ছে না।","Could not verify history. Stale private records are not displayed.")},Modifier.testTag("history-problem"))}
       guest->{Text(t("এই ডিভাইসে অতিথির অনুসন্ধান","Guest searches on this device"),Modifier.testTag("history-guest"),style=MaterialTheme.typography.titleLarge)
          Text(t("অ্যাকাউন্টের ইতিহাসের সঙ্গে মিলবে না। কথাগুলো জনপ্রিয় তালিকায় পাঠানো হয় না।","Separate from account history. These phrases are not sent to a trending list."))
          s.local.forEach{q->OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp)){Text(q);Row{TextButton(onClick={replayParameters(null,q)?.let{open("product-list",it)}}){Text(t("আবার খুঁজুন","Search again"))}
             TextButton(onClick={vm.review(q)}){Text(t("সরান","Remove"))}}}}}
          if(s.local.isNotEmpty())OutlinedButton(onClick={vm.review(null)}){Text(t("ডিভাইসের তালিকা মুছুন","Clear device history"))}}
       record!=null->{Text(t("সাম্প্রতিক অনুসন্ধান সম্পাদনা","Edit recent search"),Modifier.testTag("history-search-detail"),style=MaterialTheme.typography.titleLarge)
          ProfileFact(t("মূল শব্দ","Original query"),record.query);ProfileFact(t("উৎস","Source"),typeName(record.searchType,l))
          record.filters?.let{raw->runCatching{Json.parseToJsonElement(raw).jsonObject}.getOrNull()?.forEach{(name,value)->
              val label=when(name){"category"->t("ক্যাটাগরি","Category");"minPrice"->t("সর্বনিম্ন দর","Minimum price");"maxPrice"->t("সর্বোচ্চ দর","Maximum price");"moq"->t("সর্বোচ্চ ন্যূনতম অর্ডার","Maximum MOQ");"sortBy"->t("সাজানোর ভিত্তি","Sort by");"sortOrder"->t("সাজানোর দিক","Direction");else->null}
              val v=(value as? JsonPrimitive)?.contentOrNull;if(label!=null&&v!=null){
                  val shown=when(name){"sortOrder"->if(v=="asc")t("ঊর্ধ্বক্রম","Ascending")else if(v=="desc")t("নিম্নক্রম","Descending")else v
                      "sortBy"->when(v){"createdAt"->t("যুক্ত হওয়ার সময়","Date added");"soldCount"->t("নথিভুক্ত বিক্রি","Recorded sales");"basePrice"->t("তালিকাভুক্ত মূল্য","Listing price");"ratingAvg"->t("গড় রেটিং","Average rating");"name"->t("নাম","Name");else->v}
                      "minPrice","maxPrice","moq"->l.digits(v);else->v};ProfileFact(label,shown)}
          }}
          OutlinedTextField(edited,{if(it.length<=200)edited=it},Modifier.fillMaxWidth().testTag("history-edited-query"),label={Text(t("অনুসন্ধানের শব্দ","Search phrase"))},singleLine=true)
          Text(if(searchRoute==null)t("সংরক্ষিত ফিল্টার হুবহু প্রয়োগ করা যাবে না বা শব্দ বৈধ নয়। ভিন্ন ফলকে একই অনুসন্ধান বলা হবে না।","These filters cannot be replayed exactly, or the phrase is invalid. Different results are not presented as the same search.")
             else t("এটি নতুন ক্যাটালগ অনুসন্ধান, আগের ফলের সংখ্যা নিশ্চিত নয়। মূল ব্যক্তিগত রেকর্ড সম্পাদিত হবে না।","This starts a new catalog search. The old result count is unverified and the original record is not edited."))
          OutlinedButton(onClick={vm.review(record.id)},modifier=Modifier.testTag("history-one-clear")){Text(t("এই রেকর্ড সরান","Remove this record"))}}
       view!=null->{Text(t("পণ্য দেখার রেকর্ড","Product viewing record"),Modifier.testTag("history-view-detail"),style=MaterialTheme.typography.titleLarge)
          ListingImage(view.product.thumbnailUrl,view.product.name,Modifier.fillMaxWidth().aspectRatio(1.9f));Text(view.product.name,fontWeight=FontWeight.Bold);Text(historyQuote(view.product,l));ProfileFact(t("দেখার সময় (ঢাকা)","Viewed in Dhaka time"),labels.orderDate(view.viewedAt)?:t("অজানা","Unknown"))
          ProfileFact(t("সরবরাহকারী","Supplier"),view.product.supplier.companyName);if(view.product.requiresVariant)Text(t("দেখার রেকর্ডে নির্দিষ্ট বিকল্প বা পরিমাণ সংরক্ষিত নেই।","The view did not save a selected option or quantity."))
          view.savedMembershipId?.let{id->TextButton(onClick={open("wishlist","itemId="+encodedHistory(id))},modifier=Modifier.testTag("history-exact-saved")){Text(t("পছন্দের রেকর্ড খুলুন","Open exact saved record"))}}
          OutlinedButton(onClick={vm.review(view.id)},modifier=Modifier.testTag("history-one-clear")){Text(t("এই রেকর্ড সরান","Remove this record"))}}
       owner!=null->{Text(if(kind=="search")t("আপনার ব্যক্তিগত অনুসন্ধান","Your private searches")else t("সম্প্রতি দেখা পণ্যের ইতিহাস","Your product viewing history"),Modifier.testTag("history-list-"+kind),style=MaterialTheme.typography.titleLarge)
          Text(t("মিলে যাওয়া রেকর্ড: ","Matching records: ")+l.digits(s.total?.toString()?:t("অজানা","Unknown")))
          if(kind=="search")Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(5.dp)){(listOf<String?>(null)+searchKinds).forEach{v->
              FilterChip(selected=s.type==v,onClick={startAt=0;vm.read(type=v)},label={Text(typeName(v?:"all",l))},modifier=Modifier.testTag("history-type-"+(v?:"all")))}}
          if(kind=="viewed")Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(5.dp)){viewPeriods.forEach{v->FilterChip(selected=v==s.period,onClick={vm.choosePeriod(v)},label={Text(when(v){"today"->t("আজ","Today");"yesterday"->t("গতকাল","Yesterday");"this_week"->t("এই সপ্তাহ","This week");else->t("সব সময়","All time")})},modifier=Modifier.testTag("history-period-"+v))}}
          if(kind=="viewed"&&s.anchor!=null)Text(t("ঢাকা সময় · ","Dhaka time · ")+l.digits(s.anchor.orEmpty()),style=MaterialTheme.typography.labelSmall)
          if(rows==0&&!s.busy)Text(t("এখানে কোনো মিল নেই।","No matching records."))
          if(kind=="search")s.queries.drop(startAt).take(20).forEachIndexed{i,r->AccountRow(r.query,typeName(r.searchType,l)+" · "+(labels.orderDate(r.createdAt)?:t("তারিখ অজানা","Date unknown")),"History","history-row-"+i){vm.read(r.id)}}
          else BoxWithConstraints(Modifier.fillMaxWidth().testTag("history-view-grid")){
              val cols=if(maxWidth<270.dp||androidx.compose.ui.platform.LocalDensity.current.fontScale>=1.6f)1 else if(maxWidth>=650.dp)3 else 2
              Column(verticalArrangement=Arrangement.spacedBy(8.dp)){s.views.drop(startAt).take(20).chunked(cols).forEachIndexed{group,items->
                 Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    items.forEachIndexed{i,r->OutlinedCard(Modifier.weight(1f).testTag("history-row-"+(group*cols+i)).clickable{vm.read(r.id)}){
                        Column(Modifier.padding(7.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                          ListingImage(r.product.thumbnailUrl,r.product.name,Modifier.fillMaxWidth().aspectRatio(1.35f));Text(r.product.name,fontWeight=FontWeight.Bold)
                          Text(historyQuote(r.product,l),color=MaterialTheme.colorScheme.primary,style=MaterialTheme.typography.bodySmall)
                          Text(labels.orderDate(r.viewedAt)?:t("তারিখ অজানা","Date unknown"),style=MaterialTheme.typography.labelSmall)
                        }
                    }};repeat(cols-items.size){Spacer(Modifier.weight(1f))}
                 }
              }}
          }
          Row{if(startAt>0)TextButton(onClick={startAt=(startAt-20).coerceAtLeast(0)}){Text(t("আগের","Previous"))}
              if(startAt+20<rows)TextButton(onClick={startAt+=20}){Text(t("পরের","Next"))}else if(s.next!=null)TextButton(onClick={jump=startAt+20;vm.read(more=true)},enabled=!s.busy){Text(t("আরও রেকর্ড","More records"))}}
          s.retention?.let{Text(t("নতুন রেকর্ড যোগ হলে সর্বশেষ ","When new records are added, up to ")+l.digits(it.toString())+t("টি রাখা হয়।"," recent records are retained."),style=MaterialTheme.typography.bodySmall)}
          OutlinedButton(onClick={vm.review(null)},modifier=Modifier.testTag("history-all-clear")){Text(t("সম্পূর্ণ ইতিহাস মুছুন","Review clearing the entire history"))}
          if(s.last)TextButton(onClick={vm.original(true)}){Text(t("আগের মূল রসিদ","Previous original receipt"))}}
    }
 }}
}
