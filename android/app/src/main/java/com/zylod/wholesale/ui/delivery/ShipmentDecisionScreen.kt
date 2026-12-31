package com.zylod.wholesale.ui.delivery

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import coil.compose.AsyncImage
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.draw.clip
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.data.api.ServerConfig
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Info
import androidx.compose.ui.Alignment
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.home.homeUnit
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import java.math.BigDecimal

@Composable fun ShipmentDecisionScreen(page:String,query:String,onBack:(()->Unit)?,openPage:(String,String)->Unit){
 val r=ShipmentRoute.parse(query);val kind=if(page=="order-feedback")DecisionKind.Feedback else DecisionKind.Goods
 val feedback=kind==DecisionKind.Feedback;val ctx=LocalContext.current.applicationContext
 val l=statementLabels();val t=l::t;val title=if(feedback)t("অর্ডারের মতামত","Order feedback")else t("ডেলিভারি নিশ্চিত করুন","Record goods received")
 val parent:ShipmentReadViewModel=viewModel(key="owned-shipment-choice:"+page){ShipmentReadViewModel(ctx)}
 val p by parent.state.collectAsStateWithLifecycle()
 var selected by remember(page,query){mutableStateOf<String?>(r?.shipment)}
 var sessionTick by remember{mutableIntStateOf(0)}
 DisposableEffect(parent,r){
    val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){sessionTick++;selected=r?.shipment;parent.load(r,false)}}
    cfg.registerOnSharedPreferenceChangeListener(listener);sec.registerOnSharedPreferenceChangeListener(listener);parent.load(r,false)
    onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);sec.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val o=p.order?.takeIf{parent.current(it,r)}
 val s=o?.subOrders?.let{rows->if(selected==null)rows.singleOrNull() else rows.singleOrNull{it.id==selected}}
 if(r==null||o==null||s==null){
   Scaffold(topBar={StatementHeader(title,l,onBack)}){pad->Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(15.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
     when{r==null->{StatementNotice(t("আগে অর্ডার বেছে নিন।","Choose an order first."));StatementButton(t("আমার অর্ডার","My orders")){openPage("buyer-orders","")}}
       p.loading->LinearProgressIndicator(Modifier.fillMaxWidth())
       o==null->StatementProblem(p.failure?:503,l,{parent.load(r,false)}){openPage("login","")}
       else->{Text(t("চালান বেছে নিন","Choose a shipment"),fontSize=18.sp,fontWeight=FontWeight.Bold);StatementFact(t("অর্ডার","Order"),o.orderNumber)
           if(o.subOrders.isEmpty())StatementNotice(t("চালান নেই।","No shipment is recorded."))
           o.subOrders.forEach{leg->OutlinedButton({selected=leg.id},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("decision-choose-"+leg.id)){Text((leg.supplier?.companyName?:"")+" · "+leg.id)}}}
     }
   }};return
 }
 val route=ShipmentRoute(o.id,s.id)
 key(page,sessionTick,o.id,s.id){
    val back:()->Unit={if(r.shipment==null&&o.subOrders.size>1)selected=null else onBack?.invoke()}
    DecisionBody(kind,route,title,o.orderNumber,s.supplier?.companyName,s.items,back,openPage)
 }
}
@Composable private fun DecisionBody(kind:DecisionKind,r:ShipmentRoute,title:String,orderNumber:String,supplier:String?,articles:List<ShipmentArticle>,onBack:()->Unit,openPage:(String,String)->Unit){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val t=l::t;val lang=LocalZylodLanguage.current
 val vm:ShipmentDecisionViewModel=viewModel(key="filing:"+kind.name+":"+r.query()){ShipmentDecisionViewModel(ctx)}
 val s by vm.state.collectAsStateWithLifecycle();LaunchedEffect(vm,r){vm.load(r,kind)}
 var delivery by remember{mutableIntStateOf(0)};var seller by remember{mutableIntStateOf(0)};var quality by remember{mutableIntStateOf(0)}
 var note by remember{mutableStateOf("")};var review by remember{mutableStateOf(false)};var notReceived by remember{mutableStateOf(false)};var confirmed by remember{mutableStateOf(false)};var invalid by remember{mutableStateOf(false)}
 var fullRating by remember{mutableStateOf(false)};var measuring by remember{mutableStateOf(false)};var context by remember{mutableStateOf(false)}
 val draft=remember(s.goods?.revision){mutableStateMapOf<String,String>()}
 val f=s.feedback;val q=s.goods;val receipt=s.issued
 val original=f?.receipt
 val collection=q?.lines?.associate{it.orderItemId to (draft[it.orderItemId]?:if(it.previousReceived>0)BigDecimal.valueOf(it.previousReceived).stripTrailingZeros().toPlainString()else "")}
 fun stars()=ServiceStars(r.shipment!!,delivery,seller,quality.takeIf{it>0},note.trim())
 val action:()->Unit={
   if(kind==DecisionKind.Goods&&!measuring&&!review){measuring=true;invalid=false}
   else if(fullRating&&!review){fullRating=false;invalid=false}
   else if(!s.busy&&vm.active(r)){val counts=q?.let{it.decision(collection.orEmpty(),confirmed)}
       val ok=if(kind==DecisionKind.Feedback)stars().valid()else counts!=null
       if(!ok)invalid=true
       else if(!review){invalid=false;review=true}
       else{if(kind==DecisionKind.Feedback)vm.file(r,stars=stars())else vm.file(r,counts=counts);review=false}}
 }
 val canEdit=!s.busy&&!s.pending&&s.error==null&&original==null&&receipt==null&&
    (f?.eligibility?.canFile==true||q?.eligibility?.canFile==true)&&vm.active(r)
 val back:()->Unit={if(review)review=false else if(notReceived)notReceived=false else if(fullRating)fullRating=false else if(measuring)measuring=false else if(context)context=false else onBack()}
 BackHandler(review||notReceived||fullRating||measuring||context){back()}
 Scaffold(containerColor=Color(0xfffbfaf9),contentColor=Color(0xff211911),topBar={
    StatementHeader(title,l,back,actions=listOf(t("চালানের তথ্য","Shipment details") to {context=!context},t("অর্ডার দেখুন","View order") to {openPage("order-detail","orderId="+r.order)}))
 },bottomBar={
    val canReturn=notReceived||receipt!=null||original!=null
    if(canEdit||canReturn)Surface{Column{HorizontalDivider();Button(if(canReturn)({if(notReceived)back() else onBack()}) else action,
        Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=14.dp,vertical=8.dp).heightIn(min=48.dp).testTag(if(canReturn)"decision-return" else "decision-primary"),
        shape=RoundedCornerShape(10.dp),colors=ButtonDefaults.buttonColors(containerColor=Color(0xffc90019))){Text(when{
          canReturn->t("ফিরে যান","Go back")
          review->if(kind==DecisionKind.Feedback)t("মতামত জমা দিন","Submit private feedback")else t("গণনা নথিভুক্ত করুন","File physical count")
          fullRating->t("পরবর্তী ধাপ","Next step")
          kind==DecisionKind.Goods&&!measuring->t("প্রাপ্তি যাচাই করুন","Review goods received")
          kind==DecisionKind.Feedback->t("মতামত পর্যালোচনা","Review feedback")
          else->t("পর্যালোচনা শেষ","Review physical count")
        })}}}
 }){pad->key(review,notReceived,fullRating,measuring,s.pending,original?.id,receipt?.id){Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(14.dp).testTag("shipment-decision"),
     verticalArrangement=Arrangement.spacedBy(10.dp)){
   if(context){StatementSection{StatementFact(t("অর্ডার","Order"),orderNumber);StatementFact(t("চালান","Shipment"),r.shipment!!)
      supplier?.takeIf(String::isNotBlank)?.let{StatementFact(t("সরবরাহকারী","Supplier"),it)}}}
   when{
    s.pending->{StatementNotice(when(s.message){"not_found"->t("এখনও মূল রসিদ নেই। জমা আবার পাঠাবেন না।","No original is recorded yet. Do not submit again.")
      "conflict"->t("মূল রসিদের সঙ্গে অনুরোধ মেলেনি।","The original filing and request conflict.")
      else->t("আগের জমার ফল অনিশ্চিত। শুধু মূল রসিদ পড়ুন।","The previous filing is unconfirmed. Check its original receipt only.")})
      if(!s.busy)StatementButton(t("মূল রসিদ খুঁজুন","Read original filing")){vm.recover(r)}}
    s.busy->LinearProgressIndicator(Modifier.fillMaxWidth())
    s.error!=null->{if(s.message=="review_changed")StatementNotice(t("এই শর্তে জমা গ্রহণ হয়নি। বর্তমান চালান নতুন করে পর্যালোচনা করুন।","The reviewed terms were rejected. Read the current shipment before reviewing again."))
        StatementProblem(s.error!!,l,{review=false;confirmed=false;vm.load(r,kind)}){openPage("login","")}}
    !vm.active(r)->StatementNotice(t("বর্তমান অ্যাকাউন্ট যাচাই করা যায়নি।","The current account could not be verified."))
    original!=null->{
       Text(t("ব্যক্তিগত মতামত জমা হয়েছে","Private feedback filed"),modifier=Modifier.testTag("feedback-filed"),fontSize=19.sp,fontWeight=FontWeight.Bold)
       StatementSection{StatementFact(t("মূল রেফারেন্স","Original reference"),original.id);StatementFact(t("ডেলিভারি রেটিং","Delivery rating"),l.qty(original.deliveryRating.toDouble())+"/"+l.qty(5.0))
         StatementFact(t("সরবরাহকারীর রেটিং","Supplier rating"),l.qty(original.supplierRating.toDouble())+"/"+l.qty(5.0))
         original.productQualityRating?.let{StatementFact(t("পণ্যের মান","Product quality"),l.qty(it.toDouble())+"/"+l.qty(5.0))};if(original.comment.isNotBlank())Text(original.comment,Modifier.padding(12.dp))
         StatementFact(t("জমার সময় (ঢাকা)","Filed (Dhaka)"),l.orderDate(original.submittedAt)?:t("নথিভুক্ত নেই","Not recorded"))
         StatementFact(t("পর্যালোচনার বর্তমান অবস্থা","Current moderation status"),when(f?.moderation?.status){"pending","pending_review"->t("অপেক্ষমাণ","Pending");"reviewed"->t("পর্যালোচিত","Reviewed");else->t("অনিশ্চিত","Unconfirmed")})}
       StatementNotice(t("এটি প্রকাশ্য পণ্য রিভিউ নয়। পণ্যের তারকা বা সরবরাহকারীর প্রকাশ্য রেটিং বদলায়নি।","This is not a public product review. Public product and supplier ratings were not changed."))
    }
    receipt!=null->{
        Text(t("আপনার গণনা নথিভুক্ত হয়েছে","Your physical count was recorded"),modifier=Modifier.testTag("goods-filed"),fontSize=19.sp,fontWeight=FontWeight.Bold)
        StatementSection{StatementFact(t("রসিদ","Receipt"),receipt.id);StatementFact(t("ক্রম","Filing number"),l.qty(receipt.sequence.toDouble()))
         receipt.lines.forEach{m->HorizontalDivider();StatementFact(t("অর্ডার লাইন","Order line"),m.orderItemId)
           StatementFact(t("মোট প্রাপ্ত","Cumulative received"),l.qty(m.receivedQuantity)+" "+homeUnit(m.purchaseBasis.unit,lang));StatementFact(t("এইবার নতুন","Newly received"),l.qty(m.newlyReceived)+" "+homeUnit(m.purchaseBasis.unit,lang))}}
        StatementNotice(t("এটি ক্রেতার গণনা। ক্যারিয়ারের প্রমাণ, স্টক পরিবর্তন বা টাকা ছাড় নয়।","Buyer-entered measurement only. No carrier proof, stock adjustment, or financial release."))
        if(q?.latestReceipt!=null){
          if(receipt.sequence>1)DeliveryOption(t("আগের গণনার রসিদ","Previous count receipt"),"goods-previous"){vm.history(r,receipt.sequence-1)}
          if(receipt.sequence<q.latestReceipt.sequence)DeliveryOption(t("পরের গণনার রসিদ","Next count receipt"),"goods-next"){vm.history(r,receipt.sequence+1)}
        }
        StatementButton(t("বর্তমান অবশিষ্ট পরিমাণ দেখুন","Read current remaining quantities")){confirmed=false;vm.load(r,kind)}
    }
    notReceived->{
        Text(t("পণ্য এখনও পাইনি","Goods not yet received"),fontSize=19.sp,fontWeight=FontWeight.Bold)
        DecisionMark(false);StatementSection{StatementFact(t("পণ্য","Goods"),t("পণ্য এখনও পাইনি","Not received"))
          StatementFact(t("বার্তা","Message"),t("গ্রহণ নিশ্চিত করবেন না","Do not confirm receipt"))}
        StatementNotice(t("পণ্য না পেলে প্রাপ্তি নিশ্চিত করবেন না। কোনো গণনা, নিষ্পত্তি বা পেমেন্ট জমা হয়নি।","Do not confirm receipt without the goods. No count, settlement, or payment has been submitted."))
        StatementButton(t("চালানের চ্যাট","Shipment conversation")){openPage("delivery-chat",r.query())}
        OutlinedButton({openPage("create-ticket","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t("আলাদা অভিযোগের টিকিট খুলুন","Open separate support ticket"))}
    }
    f!=null->{
      if(!f.eligibility.canFile)StatementNotice(t("এই চালানের ডেলিভারি সম্পন্ন না হলে মতামত জমা যায় না।","Feedback is available after this shipment is delivered."))
      else if(review){
          Text(t("মতামত পর্যালোচনা","Review feedback"),Modifier.testTag("feedback-review-summary"),fontSize=19.sp,fontWeight=FontWeight.Bold)
          StatementSection{StatementFact(t("অর্ডার","Order"),orderNumber);StatementFact(t("ডেলিভারি রেটিং","Delivery rating"),l.qty(delivery.toDouble())+" / "+l.qty(5.0));StatementFact(t("সরবরাহকারী রেটিং","Supplier rating"),l.qty(seller.toDouble())+" / "+l.qty(5.0))
            if(quality>0)StatementFact(t("পণ্যের মান","Product quality"),l.qty(quality.toDouble()));if(note.isNotBlank())StatementFact(t("মতামত","Comment"),note.trim())}
          StatementNotice(t("শুধু এই চালানের ব্যক্তিগত মতামত। প্রকাশ্য পণ্য রেটিং বদলাবে না।","Private shipment feedback only. Public product ratings will not change."))
          TextButton({review=false},Modifier.heightIn(min=48.dp)){Text(t("সংশোধন করুন","Edit"))}
      }else if(fullRating){
         Text(t("অর্ডারের রেটিং","Order ratings"),Modifier.testTag("feedback-rating-detail"),fontSize=19.sp,fontWeight=FontWeight.Bold)
         RatingNumber(t("পণ্য (ঐচ্ছিক)","Product (optional)"),quality,"quality"){quality=it}
         RatingNumber(t("ডেলিভারি","Delivery"),delivery,"delivery"){delivery=it}
         RatingNumber(t("সরবরাহকারী","Supplier"),seller,"supplier"){seller=it}
         FeedbackText(note){note=it}
      }else{
        Text(t("আপনার কেনাকাটার অভিজ্ঞতা জানান","Share your ordering experience"),fontSize=19.sp,fontWeight=FontWeight.Bold)
        CommercialLineCard(articles,orderNumber)
        Stars(t("ডেলিভারি রেটিং","Delivery rating"),"delivery",delivery){delivery=it;invalid=false}
        Stars(t("সরবরাহকারী রেটিং","Supplier rating"),"supplier",seller){seller=it;invalid=false}
        FeedbackText(note){note=it}
        TextButton({fullRating=true},Modifier.heightIn(min=48.dp).testTag("feedback-all-ratings")){Text(t("পণ্যের রেটিং ও বিস্তারিত","Product rating and details"))}
      }
    }
    q!=null->{
       if(!q.eligibility.canFile){StatementNotice(when(q.eligibility.reason){"all_quantities_recorded"->t("সব পরিমাণ আগেই নথিভুক্ত।","All quantities have already been recorded.");"shipment_not_delivered"->t("চালান সরবরাহের পরে আপনার গণনা নথিভুক্ত করা যাবে।","Physical counts can be filed after shipment delivery.")
        else->t("এই অর্ডারের মূল একক বা পরিমাণ নিশ্চিত নয়। গণনা জমা দেওয়া যাবে না।","Original units or quantities could not be verified. Counts cannot be filed.")})}
       else if(!measuring&&!review){
         DecisionMark(true);Text(t("পণ্য হাতে পেয়েছেন কি?","Have you received the goods?"),Modifier.align(Alignment.CenterHorizontally),fontSize=19.sp,fontWeight=FontWeight.Bold)
         CommercialLineCard(articles,orderNumber)
         StatementSection{StatementFact(t("অর্ডার","Order"),orderNumber);StatementFact(t("অর্ডারের লাইন","Order lines"),l.qty(q.lines.size.toDouble()))
           StatementFact(t("পরিমাণ ও মান","Quantity and condition"),t("হাতে যাচাই করুন","Check the actual goods"))}
       }else{Text(if(review)t("প্রাপ্তির গণনা পর্যালোচনা","Review physical count")else t("পণ্য গ্রহণ যাচাই","Verify goods received"),fontSize=19.sp,fontWeight=FontWeight.Bold)
           StatementNotice(t("প্রতি লাইনে এখন পর্যন্ত হাতে পাওয়া মোট পরিমাণ দিন। না পাওয়া লাইনে ০ লিখুন। এটি মজুত, পেমেন্ট বা টাকা ছাড়ে প্রভাব ফেলে না।","Enter the total physically received so far for each line; enter zero on an untouched line. This does not release funds or adjust stock."))
           q.lines.forEach{a->val basis=a.purchaseBasis!!;val unit=homeUnit(basis.unit,lang);val originalName=a.pickingIdentity?.takeIf{it.evidence=="order_time"}
             StatementSection{StatementFact(t("পণ্য","Product"),originalName?.productName?:a.productId);originalName?.variantLabel?.let{StatementFact(t("অপশন","Option"),it)}
               originalName?.recordedSku?.let{StatementFact(t("এসকেইউ","SKU"),it)}
               StatementFact(t("অর্ডারকৃত","Ordered"),l.qty(a.orderedQuantity)+" "+unit);basis.bundleSize?.let{StatementFact(t("প্রতি প্যাক","Per pack"),l.qty(it)+" "+homeUnit(basis.baseUnit,lang))}
               StatementFact(t("আগে নথিভুক্ত","Previously counted"),l.qty(a.previousReceived)+" "+unit)
               if(review)StatementFact(t("প্রাপ্ত মোট","Cumulative receipt"),lang.digits(collection.orEmpty()[a.orderItemId].orEmpty())+" "+unit)
               else OutlinedTextField(collection.orEmpty()[a.orderItemId].orEmpty(),{if(it.length<=32){draft[a.orderItemId]=it;invalid=false}},Modifier.fillMaxWidth().padding(9.dp).testTag("goods-count-"+a.orderItemId),
                   singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),label={Text(t("মোট প্রাপ্ত পরিমাণ","Cumulative quantity received"))})}}
           if(!review){Row(Modifier.fillMaxWidth().heightIn(min=48.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){Checkbox(confirmed,{confirmed=it;invalid=false},Modifier.testTag("goods-measured"))
             Text(t("আমি হাতে পণ্য গুনে দেখেছি","I physically counted the goods"))}}else OutlinedButton({review=false},Modifier.heightIn(min=48.dp)){Text(t("গণনা সংশোধন করুন","Edit count"))}}
       if(!review&&!measuring){DeliveryOption(t("পণ্য এখনও পাইনি","Goods not yet received"),"goods-not-received"){notReceived=true}
           DeliveryOption(t("চালানের প্রমাণ দেখুন","View shipment evidence"),"goods-open-evidence"){openPage("delivery-proof",r.query())}
           q.latestReceipt?.let{last->DeliveryOption(t("সর্বশেষ গণনার রসিদ","Latest count receipt"),"goods-latest"){vm.history(r,last.sequence)}
              if(last.sequence>1)DeliveryOption(t("প্রথম গণনার রসিদ","First count receipt"),"goods-first"){vm.history(r,1)}}}
    }
   }
   if(invalid)StatementNotice(if(kind==DecisionKind.Feedback)t("ডেলিভারি ও সরবরাহকারীর রেটিং ১–৫ বেছে নিন।","Choose 1–5 for both delivery and supplier.")
        else t("প্রতিটি লাইনে সঠিক মোট পরিমাণ দিন এবং হাতে গণনা নিশ্চিত করুন। আগের চেয়ে কম, অর্ডারের বেশি বা অপরিবর্তিত গণনা জমা যায় না।","Enter each exact cumulative amount and confirm the physical count. It cannot decrease, exceed the order, or leave all quantities unchanged."))
 }}}
}
@Composable private fun DeliveryOption(name:String,tag:String,action:()->Unit){OutlinedButton(action,Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag)){Text(name)}}
@Composable private fun Stars(title:String,tag:String,value:Int,onSelect:(Int)->Unit){
 val l=statementLabels();Text(title,fontSize=15.sp,fontWeight=FontWeight.Bold)
 Row{for(n in 1..5){val name=title+" "+l.qty(n.toDouble())+" / "+l.qty(5.0)
  Box(Modifier.sizeIn(minWidth=48.dp,minHeight=48.dp).testTag("rating-"+tag+"-"+n).clickable(role=Role.RadioButton){onSelect(n)}.semantics{contentDescription=name;selected=n==value},
   contentAlignment=androidx.compose.ui.Alignment.Center){Icon(ZylodIcons.glyph("Star",filled=n<=value),null,tint=Color(0xffc28a00),modifier=Modifier.size(26.dp))}}}
}


@Composable private fun DecisionMark(received:Boolean){val t=statementLabels()::t
 Box(Modifier.fillMaxWidth().padding(top=8.dp),contentAlignment=Alignment.Center){
  Surface(shape=CircleShape,color=if(received)Color(0xffdbf4e5)else Color(0xffffe6e4)){
   Box(Modifier.size(62.dp),contentAlignment=Alignment.Center){Icon(if(received)ZylodIcons.glyph("Package") else Icons.Outlined.Info,
     t("চালানের অবস্থা","Shipment status"),tint=if(received)Color(0xff237b55)else Color(0xffc90019),modifier=Modifier.size(28.dp))}}}}
@Composable private fun CommercialLineCard(items:List<ShipmentArticle>,order:String){val l=statementLabels();val t=l::t
 Surface(color=Color.White,shape=RoundedCornerShape(11.dp),border=BorderStroke(1.dp,Color(0xffece9e5))){
  Row(Modifier.fillMaxWidth().padding(12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)){
    val ctx=LocalContext.current;val article=items.firstOrNull();val url=article?.catalogImage(ServerConfig.cached(ctx));var failed by remember(url){mutableStateOf(false)};var loaded by remember(url){mutableStateOf(false)}
    Surface(shape=RoundedCornerShape(8.dp),color=Color(0xfff3f0ed)){Box(Modifier.size(46.dp),contentAlignment=Alignment.Center){
       if(url!=null&&!failed)AsyncImage(model=url,contentDescription=t("বর্তমান ক্যাটালগের পণ্যের ছবি","Current catalogue product photo"),contentScale=ContentScale.Crop,
           modifier=Modifier.fillMaxSize().clip(RoundedCornerShape(8.dp)).testTag(if(loaded)"shipment-catalog-thumbnail" else "shipment-catalog-thumbnail-loading"),onSuccess={loaded=true},onError={failed=true})
       else Icon(ZylodIcons.glyph("Package"),null,tint=Color(0xff785b46),modifier=Modifier.size(26.dp))}}
    Column{Text(items.firstOrNull()?.archiveName()?:order,fontWeight=FontWeight.Bold);Text(if(items.size<=1)t("আপনার অর্ডারের পণ্য","Your ordered goods")else t("এই চালানের পণ্য: ","Shipment lines: ")+l.qty(items.size.toDouble()),fontSize=12.sp,color=Color.DarkGray)}
  }}}
@Composable private fun FeedbackText(note:String,change:(String)->Unit){val t=statementLabels()::t
 Text(t("মতামত","Comment"),fontWeight=FontWeight.SemiBold);OutlinedTextField(note,{if(it.length<=1200)change(it)},Modifier.fillMaxWidth().testTag("feedback-comment"),
 placeholder={Text(t("আপনার মতামত লিখুন","Write your feedback"))},minLines=2,shape=RoundedCornerShape(9.dp))}
@Composable private fun RatingNumber(label:String,value:Int,tag:String,change:(Int)->Unit){val l=statementLabels();Text(label,fontWeight=FontWeight.SemiBold)
 OutlinedTextField(if(value==0)""else l.qty(value.toDouble()),{text->if(text.isEmpty())change(0)else if(text.length==1)text[0].digitToIntOrNull()?.takeIf{it in 1..5}?.let(change)},
 Modifier.fillMaxWidth().testTag("feedback-number-"+tag),placeholder={Text(l.qty(1.0)+"–"+l.qty(5.0))},singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),shape=RoundedCornerShape(8.dp))}
