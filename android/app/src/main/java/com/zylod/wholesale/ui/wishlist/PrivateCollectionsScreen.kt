package com.zylod.wholesale.ui.wishlist

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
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
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.AccountRow
import com.zylod.wholesale.ui.profile.ProfileFact
import com.zylod.wholesale.ui.theme.*

private fun actionName(a:String,l:ZylodLanguage)=when(a){
 "create"->l.choose("সংগ্রহ তৈরি","Create collection");"edit"->l.choose("নাম ও বিবরণ বদলান","Edit name and description");"delete"->l.choose("সংগ্রহটি মুছুন","Delete collection")
 "add"->l.choose("নির্বাচিত পণ্য রাখুন","Add selected products");"remove"->l.choose("এই সদস্য সরান","Remove this member");else->l.choose("পর্যালোচনা","Review")
}
@Composable internal fun PrivateCollectionsScreen(page:String,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val uri=remember(query){query.removePrefix("?").let{raw->Uri.parse("https://collection.invalid/"+if(raw.isEmpty())""else"?"+raw)}};val names=uri.queryParameterNames
 val a=uri.getQueryParameter("collectionId");val b=uri.getQueryParameter("id");val one=uri.getQueryParameter("memberId")
 val valid=names.all{it in setOf("id","collectionId","memberId")&&uri.getQueryParameters(it).size==1}&&(a==null||b==null||a==b)
 val id=a?:b;val vm:PrivateCollectionsViewModel=viewModel(key="private-folders-"+page){PrivateCollectionsViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 fun start(){vm.enter(if(valid)page else "invalid",id,one)}
 DisposableEffect(page,query){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
   val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k in setOf("auth_token","native_base_url"))start()}
   auth.registerOnSharedPreferenceChangeListener(listener);cfg.registerOnSharedPreferenceChangeListener(listener);start()
   onDispose{auth.unregisterOnSharedPreferenceChangeListener(listener);cfg.unregisterOnSharedPreferenceChangeListener(listener);vm.leave()}}
 val live=s.owner!=null&&vm.live();val folder=s.current?.takeIf{live};val member=s.selected?.takeIf{live};val review=s.review?.takeIf{live&&it.owner==s.owner}
 val frozen=s.frozen?.takeIf{live&&it.owner==s.owner};val receipt=s.receipt?.takeIf{frozen?.matches(it)==true}
 val stage=if(live)s.stage else "gate";val inline=s.issue in setOf("fields","storage")
 fun back(){if(frozen!=null&&receipt==null&&!s.absent||!live||stage=="list"||stage=="create"&&page=="create-collection"||stage in setOf("member","contents","edit")&&id!=null)onBack?.invoke()else vm.back()}
 BackHandler(live&&stage!="list"){back()}
 val primary=when{!live->if(s.issue=="login")t("প্রবেশ করুন","Sign in")else t("আবার পড়ুন","Read again")
    frozen!=null->if(receipt!=null||s.absent)t("বর্তমান সংগ্রহে ফিরুন","Return to current collection")else t("মূল রসিদ পড়ুন","Read original receipt")
    s.issue!=null&&!inline->t("আবার পড়ুন","Read again");review!=null->t("নিশ্চিত করুন","Confirm")
    stage in setOf("create","edit")->t("পরবর্তী ধাপ","Next step");stage=="pick"->t("নির্বাচন পর্যালোচনা","Review selection")
    stage=="member"&&member?.product?.publication=="published"->t("পণ্য দেখুন","Open product");stage=="contents"->t("পণ্য নির্বাচন","Choose products");stage=="member"->t("সংগ্রহে ফিরুন","Return to collection")
    else->t("নতুন সংগ্রহ","New collection")}
 val submit:()->Unit={when{!live->if(s.issue=="login")open("login","")else start()
    frozen!=null->if(receipt!=null||s.absent)vm.finish()else vm.recover()
    s.issue!=null&&!inline->if(folder!=null)vm.open(folder.id)else vm.list();review!=null->vm.submit()
    stage in setOf("create","edit")->vm.prepare(stage);stage=="pick"->vm.prepare("add");stage=="contents"->vm.pick()
    stage=="member"&&member!=null->{if(member.product.publication=="published")open("product-detail","productId="+Uri.encode(member.product.productId))else vm.back()}
    else->vm.create()}}
 var startAt by remember(s.owner,stage,folder?.id){mutableIntStateOf(0)};var moreAt by remember(s.owner,stage,folder?.id){mutableStateOf<Int?>(null)}
 val size=when(stage){"list"->s.folders.size;"contents"->s.members.size;"pick"->s.products.size;else->0}
 LaunchedEffect(size,moreAt,s.busy){if(!s.busy){moreAt?.let{if(size>it)startAt=it;moreAt=null};if(startAt>=size)startAt=0}}
 key(stage,folder?.id,member?.id){AuthReferenceFrame(if(stage=="create")t("নতুন সংগ্রহ","New collection")else t("সংগ্রহসমূহ","Collections"),::back,primary,submit,busy=s.busy,
    enabled=stage!="pick"||s.chosen.isNotEmpty()){
   if(inline)Text(if(s.issue=="fields")t("নাম ও বিবরণের সীমা বা নির্বাচিত পণ্য যাচাই করুন।","Check the text limits and selected products.")else t("মূল রসিদের চাবি নিরাপদে রাখা যায়নি। কোনো নতুন কাজ পাঠানো হয়নি।","The receipt key could not be saved. No new change was sent."))
   when{
     frozen!=null->{Text(if(receipt!=null)t("সংগ্রহের মূল রসিদ","Original collection receipt")else t("পূর্বের সিদ্ধান্ত যাচাই","Check the previous decision"),Modifier.testTag(if(receipt!=null)"folder-original"else if(s.absent)"folder-original-absent"else "folder-original-unresolved"),style=MaterialTheme.typography.titleLarge)
       if(receipt!=null){ProfileFact(t("কাজ","Action"),actionName(receipt.action,l));ProfileFact(t("সংগ্রহ","Collection"),receipt.collectionId)
          ProfileFact(t("তখন বদলানো সদস্য","Memberships changed then"),l.digits(receipt.affectedMembers.toString()));ProfileFact(t("তখনকার সদস্য","Members at the time"),l.digits(receipt.recordCountAfter.toString()))
          Text(t("এটি তখনকার রসিদ, নতুন সিদ্ধান্ত নয়। লিংক বা অর্ডার তৈরি হয়নি।","This is the historical receipt, not a new change. No link or order was created."))}
       else {s.filingTrace?.let{Box(Modifier.size(1.dp).testTag("folder-wire-"+it))};Text(if(s.absent)t("এই চাবিতে মূল রসিদ নেই। নতুন সিদ্ধান্তের আগে বর্তমান তথ্য আবার দেখুন।","No original receipt was found. Recheck current records before deciding again.")else t("শুধু মূল রসিদ পড়া হচ্ছে; কোনো পরিবর্তন আবার পাঠানো হবে না।","Only the original receipt is read. No change is automatically sent again."))}}
     !live||s.issue!=null&&!inline->{if(!s.busy)Text(when(s.issue){"login"->t("নিজের সংগ্রহ দেখতে প্রবেশ করুন।","Sign in to see your collections.");"scope","missing","denied"->t("এই নির্দিষ্ট সংগ্রহ বা সদস্যটি আপনার অ্যাকাউন্টে পাওয়া যায়নি।","This collection or member could not be found for your account.");"changed"->t("সংগ্রহ বদলে গেছে। বর্তমান তথ্য আবার পড়ুন।","The collection changed. Read the current record again.");else->t("নিজের সংগ্রহ যাচাই করা যায়নি।","Your collections could not be verified.")},Modifier.testTag("folder-gate"))}
     review!=null->{Text(actionName(review.action,l),Modifier.testTag("folder-review"),style=MaterialTheme.typography.titleLarge)
       review.folder?.let{ProfileFact(t("নির্বাচিত সংগ্রহ","Selected collection"),it.name);ProfileFact(t("বর্তমান সদস্য","Members now"),l.digits(it.recordCount.toString()))}
       if(review.action in setOf("create","edit")){ProfileFact(t("নাম","Name"),review.name.trim());ProfileFact(t("বিবরণ","Description"),review.description.trim().ifEmpty{t("নেই","None")})}
       if(review.action=="create")Text(t("ব্যক্তিগত ও খালি সংগ্রহ তৈরি হবে। পরের ধাপে নিজে পণ্য বাছবেন।","This creates an empty private collection. Choose products separately afterward."))
       if(review.action=="add")s.products.filter{it.product?.productId in review.chosen}.forEach{r->Text(r.product?.let{productTitle(it,l)}.orEmpty())}
       if(review.action=="remove")member?.let{ProfileFact(t("নির্বাচিত সদস্য","Selected member"),productTitle(it.product,l))}
       if(review.action=="delete")Text(t("সংগ্রহ ও তার সকল সদস্য সরবে; ক্যাটালগ পণ্য, পছন্দ বা অর্ডার সরবে না।","Deletes this collection and its memberships, not catalog products, saved items or orders."))
       TextButton(onClick=vm::back){Text(t("বাতিল","Cancel"))}}
     stage in setOf("create","edit")->{Text(t("সংগ্রহের নাম ও গোপনীয়তা","Collection name and privacy"),Modifier.testTag("folder-form"),style=MaterialTheme.typography.titleLarge)
       OutlinedTextField(s.name,{if(it.codePointCount(0,it.length)<=50)vm.field(it,s.description)},Modifier.fillMaxWidth().testTag("folder-name"),label={Text(t("নাম","Name"))},singleLine=true)
       OutlinedTextField(s.description,{if(it.codePointCount(0,it.length)<=200)vm.field(s.name,it)},Modifier.fillMaxWidth().testTag("folder-description"),label={Text(t("বিবরণ (ঐচ্ছিক)","Description (optional)"))},minLines=2)
       ProfileFact(t("দৃশ্যমানতা","Visibility"),if(stage=="create"||folder?.privacy=="PRIVATE")t("ব্যক্তিগত","Private")else t("আগের সেটিং অপরিবর্তিত","Existing setting unchanged"));Text(t("কোনো শেয়ার লিংক তৈরি হবে না।","No share link will be created."))}
     stage=="pick"->{Text(t("সংগ্রহে পণ্য নির্বাচন","Choose products for the collection"),Modifier.testTag("folder-picker"),style=MaterialTheme.typography.titleLarge)
       folder?.let{ProfileFact(t("সংগ্রহ","Collection"),it.name)};Text(t("পছন্দের তালিকা · বাছা ","Wishlist · selected ")+l.digits(s.chosen.size.toString()))
       s.products.drop(startAt).take(20).forEachIndexed{i,r->r.product?.let{p->OutlinedButton(onClick={vm.toggle(r)},enabled=p.publication=="published",modifier=Modifier.fillMaxWidth().testTag("folder-pick-"+i)){
           Text((if(p.productId in s.chosen)"✓ "else "")+productTitle(p,l)+" · "+shelfQuote(p,l))}}}}
     stage=="member"&&member!=null->{val p=member.product;Text(t("সংগ্রহের নির্বাচিত পণ্য","Selected collection product"),Modifier.testTag("folder-exact-member"),style=MaterialTheme.typography.titleLarge)
       ListingImage(p.image,p.name,Modifier.fillMaxWidth().aspectRatio(1.85f));Text(productTitle(p,l),fontWeight=FontWeight.Bold);Text(shelfQuote(p,l))
       p.sku?.let{ProfileFact(t("পণ্যের এসকেইউ","Listing SKU"),it)};AccountRow(t("সংগ্রহ থেকে সরান","Remove from this collection"),null,"Delete","folder-remove-member"){vm.prepare("remove")}}
     stage=="contents"&&folder!=null->{Text(folder.name,Modifier.testTag("folder-contents"),style=MaterialTheme.typography.titleLarge);folder.description?.let{Text(it)}
       ProfileFact(t("সদস্য","Members"),l.digits(folder.recordCount.toString()));if(folder.recordCount==0)Text(t("এখনও পণ্য রাখা হয়নি।","No products have been added."))
       s.members.drop(startAt).take(20).forEachIndexed{i,r->AccountRow(productTitle(r.product,l),shelfQuote(r.product,l),"Inventory","folder-member-"+i){vm.open(folder.id,r.id)}}
       AccountRow(t("নাম ও বিবরণ সম্পাদনা","Edit name and description"),null,"Edit","folder-edit"){vm.open(folder.id,edit=true)}
       AccountRow(t("শেয়ারের জন্য পণ্য বাছুন","Select members for a read-only link"),null,"Share","folder-share"){open("collection-shared","collectionId="+Uri.encode(folder.id))}
       AccountRow(t("সংগ্রহ মুছুন","Delete this collection"),null,"Delete","folder-delete"){vm.prepare("delete")}}
     else->{Text(t("আপনার সংগ্রহ","Your collections"),Modifier.testTag("folder-list"),style=MaterialTheme.typography.titleLarge)
       Text(t("মোট সংগ্রহ: ","Collections: ")+l.digits(s.total?.toString()?:t("অজানা","Unknown")));if(s.total==0)Text(t("নিজস্ব পণ্য গুছিয়ে রাখতে নতুন সংগ্রহ তৈরি করুন।","Create a collection to organize products."))
       s.folders.drop(startAt).take(20).forEachIndexed{i,f->AccountRow(f.name,l.digits(f.recordCount.toString())+t("টি পণ্য"," products"),"Folder","folder-row-"+i){vm.open(f.id)}}
       if(s.last)TextButton(onClick={vm.recover(true)},modifier=Modifier.testTag("folder-last-original")){Text(t("আগের মূল রসিদ","Previous original receipt"))}}
   }
   if(live&&s.issue==null&&stage in setOf("list","contents","pick"))Row{
     if(startAt>0)TextButton(onClick={startAt=(startAt-20).coerceAtLeast(0)}){Text(t("আগের পৃষ্ঠা","Previous"))}
     if(startAt+20<size)TextButton(onClick={startAt+=20},modifier=Modifier.testTag("folder-more")){Text(t("পরের পৃষ্ঠা","Next"))}
     else if((if(stage=="pick")s.productNext else s.next)!=null)TextButton(onClick={moreAt=startAt+20;when(stage){"list"->vm.list(true);"pick"->vm.pick(true);else->folder?.id?.let{vm.open(it,more=true)}}},modifier=Modifier.testTag("folder-more")){Text(t("আরও রেকর্ড","More records"))}}
 }}
}
