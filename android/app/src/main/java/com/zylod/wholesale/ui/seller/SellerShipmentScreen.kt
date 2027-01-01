package com.zylod.wholesale.ui.seller

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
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
import com.zylod.wholesale.ui.pdp.pdpUnit
import com.zylod.wholesale.ui.theme.*
import com.zylod.wholesale.ui.wishlist.decimals

internal fun shipState(s:String?,l:ZylodLanguage):String {val t=l::choose;return when(s){
 "all"->t("সকল","All");"pending"->t("নতুন","Pending");"confirmed"->t("গৃহীত","Confirmed");"packed"->t("প্যাক করা","Packed");"shipped"->t("হস্তান্তর নথিভুক্ত","Reported shipped");"delivered"->t("ডেলিভারি সম্পন্ন","Marked delivered");"cancelled"->t("বাতিল","Cancelled");"returned"->t("ফেরত","Returned");else->t("নিশ্চিত নয়","Unconfirmed")}}
@Composable private fun Picking(l:ZylodLanguage,lines:List<ShipmentLine>){val t=l::choose
 for(x in lines){val p=x.pickingIdentity;val basis=x.purchaseBasis;ElevatedCard(Modifier.fillMaxWidth().testTag("seller-pick-line-"+x.id)){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
    Text(p?.productName?:t("মূল পণ্যের পরিচয় নেই","Original product identity unavailable"),fontWeight=FontWeight.Bold);p?.variantLabel?.let{Text(t("মূল বিকল্প: ","Recorded option: ")+it)};p?.recordedSku?.let{Text(t("মূল SKU: ","Recorded SKU: ")+it)};listOfNotNull(p?.variantSku,p?.productSku,p?.recordedSku).distinct().takeIf{it.isNotEmpty()}?.let{Text(it.joinToString(" · "))}
    Text(t("অর্ডারের পরিমাণ: ","Ordered: ")+decimals(x.quantity,l)+" "+(basis?.unit?.let{pdpUnit(it)}?:t("একক অজানা","unit unconfirmed")));if(basis?.bundleSize!=null)Text(t("প্রতি প্যাকে: ","Per pack: ")+decimals(basis.bundleSize,l)+" "+pdpUnit(basis.baseUnit))
    Text(t("মূল এককদর: ","Recorded unit price: ")+decimals(x.unitPrice,l)+t(" · সারির মূল্য: "," · line value: ")+decimals(x.totalPrice,l))}}}}
@Composable internal fun SellerShipmentScreen(onBack:(()->Unit)?,open:(String,String)->Unit,query:String,section:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val u=remember(query){Uri.parse(sellerRouteUri(query))}
 val orders=listOfNotNull(u.getQueryParameter("orderId"),u.getQueryParameter("id"));val oid=orders.singleOrNull();val selectors=listOfNotNull(u.getQueryParameter("shipmentId"),u.getQueryParameter("subOrderId"));val sid=selectors.singleOrNull()
 val routeValid=u.queryParameterNames.all{it in setOf("orderId","id","shipmentId","subOrderId","status","q")&&u.getQueryParameters(it).size==1}&&orders.size<=1&&selectors.size<=1&&(sid==null||oid!=null)
 val target=if(!routeValid)ShipmentRef("","")else if(oid!=null&&sid!=null)ShipmentRef(oid,sid)else null
 val initialStatus=u.getQueryParameter("status")?:"all";val initialQ=u.getQueryParameter("q").orEmpty()
 val vm:SellerShipmentViewModel=viewModel(key="participating-seller-shipments"){SellerShipmentViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 val d=s.detail;val row=d?.row;val key=s.key;val p=s.milestone;val c=s.cancellation;val current=s.section
 var filter by remember(query){mutableStateOf(initialQ)};var note by remember(s.owner,row?.ref(),row?.status,if(current=="review")if(c==null)"milestone"else "cancel"else current){mutableStateOf("")}
 var tracking by remember(s.owner,row?.ref(),row?.status){mutableStateOf("")}
 DisposableEffect(query,section){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);fun enter(){vm.enter(target,section,initialStatus,initialQ,oid?.takeIf{sid==null})}
    val f=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url")enter()};auth.registerOnSharedPreferenceChangeListener(f);cfg.registerOnSharedPreferenceChangeListener(f);enter();onDispose{auth.unregisterOnSharedPreferenceChangeListener(f);cfg.unregisterOnSharedPreferenceChangeListener(f);vm.leave()}}
 fun back(){if(!vm.backWithin())onBack?.invoke()};BackHandler(onBack!=null){back()}
 val title=when(current){"detail"->t("বিক্রেতার অর্ডার বিস্তারিত","Seller order detail");"milestone"->t("অর্ডার পূরণ","Fulfill shipment");"cancel"->t("বিক্রেতা বাতিল পর্যালোচনা","Review seller cancellation");"review"->t("জমার আগে মিলিয়ে নিন","Check before filing");"receipt"->t("মূল জমার রসিদ","Original filing receipt");else->t("বিক্রেতার অর্ডার","Seller orders")}
 val action=when{key!=null->if(s.filed!=null||s.cancelled!=null||s.absent)t("চালানে ফিরুন","Return to shipment")else t("মূল রসিদ পড়ুন","Read original");s.shop==null->if(s.issue=="login")t("প্রবেশ করুন","Sign in")else t("আবার দেখুন","Try again")
    current=="register"->if(s.rows.isNotEmpty())t("অর্ডার বিস্তারিত","Order detail")else t("তালিকা আবার পড়ুন","Reload register");current=="review"->if(c!=null)t("নির্দিষ্ট চালান বাতিল নিশ্চিত করুন","Confirm this shipment cancellation")else t("এই ধাপ নিশ্চিত করুন","Confirm this milestone");current=="detail"->t("অর্ডার পূরণ","Fulfill shipment");else->t("পর্যালোচনা করুন","Review")}
 fun main(){when{key!=null->if(s.filed!=null||s.cancelled!=null||s.absent)vm.finish()else vm.recover();s.shop==null->if(s.issue=="login")open("login","")else vm.enter(target,section,initialStatus,initialQ,oid?.takeIf{sid==null});current=="register"->{val r=s.rows.getOrNull(s.start);if(r!=null)vm.select(r.ref(),section.takeIf{it in setOf("milestone","cancel")}?:"detail")else vm.filter(s.status,filter)}
    current=="review"->vm.confirm();current=="detail"&&row!=null->vm.select(row.ref(),"milestone");current=="milestone"||current=="cancel"->vm.review(note,if(current=="milestone"&&row?.nextMilestone=="shipped")tracking else "")}}
 AuthReferenceFrame(title,if(onBack==null)null else ::back,action,::main,enabled=!s.busy&&(current!="milestone"||row?.nextMilestone!=null)&&(current!="cancel"||note.trim().length in 3..500),busy=s.busy,modifier=Modifier.testTag(if(current=="detail")"seller-picking-scroll" else "seller-shipment-"+current)){
    if(s.issue!=null)Text(when(s.issue){"login"->t("বিক্রেতা অ্যাকাউন্টে প্রবেশ করুন।","Sign in with your seller account.");"denied"->t("অনুমোদিত বিক্রেতার প্রবেশাধিকার প্রয়োজন।","An approved seller profile is required.");"scope","missing"->t("এই দোকানের নির্দিষ্ট চালান পাওয়া যায়নি।","This store’s exact shipment was not found.");"terms"->t("কারণ, মন্তব্য ও চালান নম্বর পরীক্ষা করুন।","Check the reason, note and tracking reference.");"changed"->t("চালান, মূল প্যাকিং বা অর্থের তথ্য এখন এই পরিবর্তনের অনুমতি দেয় না।","Current shipment, original picking or financial evidence does not permit this change.");"limit"->t("অনুরোধ সীমিত হয়েছে। পরে আবার দেখুন।","Too many requests. Try later.");else->t("নথিটি নিশ্চিত করা যায়নি।","Could not verify this record.")},Modifier.testTag("shipment-problem-"+s.issue),color=MaterialTheme.colorScheme.error)
    when{
    key!=null->{Text(t("শুধু মূল জমাটি পড়া হচ্ছে। আরেকটি পরিবর্তন পাঠানো হবে না।","Read the original only. This will not submit another change."));val a=s.filed;val b=s.cancelled
      if(a!=null||b!=null){Text(t("মূল জমা মিলেছে","Original matched"),Modifier.testTag("shipment-original-matched"),fontWeight=FontWeight.Bold);Line(t("অর্ডার","Order"),a?.orderNumber?:b!!.orderNumber);Line(t("নিজস্ব চালান","Own shipment"),key.ref.shipmentId);Line(t("পরিবর্তন","Change"),shipState(key.from,l)+" → "+shipState(key.to,l));Line(t("নথিভুক্ত সময়","Recorded at"),l.digits(a?.recordedAt?:b!!.recordedAt))
       if(a!=null){a.note?.let{Line(t("বিক্রেতার মন্তব্য","Seller note"),it)};a.trackingNumber?.let{Line(t("বিক্রেতার চালান নম্বর","Seller tracking reference"),it)};Picking(l,a.originalPickingLines)}
       else if(b!=null){Line(t("কারণ","Reason"),b.reason);Line(t("অর্ডারের ধার্য মূল্য কমেছে","Recorded charge reduction"),decimals(b.orderChargeReduction,l));Text(t("বাতিলের রসিদ; অর্থ ফেরত বা ব্যাংক স্থানান্তর নয়।","Cancellation receipt, not a refund or bank transfer."))}}
       else if(s.absent)Text(t("এই চাবির জমা পাওয়া যায়নি।","No filing found with this key."),Modifier.testTag("shipment-original-absent"))}
    s.shop==null->Unit
    current=="register"->{Text(t("অর্ডার গ্রহণ ও পূরণ করুন","Receive and fulfill orders"),style=MaterialTheme.typography.headlineSmall)
      Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){for(f in shipmentStates)FilterChip(selected=s.status==f,onClick={vm.filter(f,filter)},label={Text(shipState(f,l))},modifier=Modifier.heightIn(min=48.dp).testTag("shipment-filter-"+f))}
      OutlinedTextField(filter,{filter=it},singleLine=true,label={Text(t("অর্ডার নম্বর, মূল SKU বা ট্র্যাকিং","Order number, original SKU or tracking"))},modifier=Modifier.fillMaxWidth().testTag("shipment-query"))
      Link(t("পুরো তালিকায় খুঁজুন","Search all matching shipments"),"shipment-search"){vm.filter(s.status,filter)}
      s.total?.let{Text(t("নিজের চালান: ","My shipments: ")+l.digits(it.toString()),Modifier.testTag("shipment-total"))}
      for(r in s.rows.drop(s.start).take(20)){OutlinedCard(onClick={vm.select(r.ref(),section.takeIf{it in setOf("milestone","cancel")}?:"detail")},modifier=Modifier.fillMaxWidth().testTag("shipment-row-"+r.shipmentId)){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(5.dp)){Text(r.orderNumber,fontWeight=FontWeight.Bold);Text(shipState(r.status,l),color=MaterialTheme.colorScheme.primary)
        val groups=r.quantitySummary.groups;groups.forEach{Text(l.digits(it.quantity)+" "+pdpUnit(it.unit)+(it.bundleSize?.let{n->" · "+decimals(n,l)+" "+pdpUnit(it.baseUnit)}?:""))};if(r.quantitySummary.unaggregatedLineCount>0)Text(t("একক অমীমাংসিত সারি: ","Lines without a comparable unit: ")+l.digits(r.quantitySummary.unaggregatedLineCount.toString()))}}}
      if(s.start>0)Link(t("আগের পাতা","Previous page"),"shipment-prev"){vm.turn(false)};if(s.start+20<s.rows.size||s.after!=null)Link(t("পরের পাতা","Next page"),"shipment-next"){vm.turn(true)}
      Link(t("বাল্ক অর্ডার চাহিদা","Wholesale requests"),"shipment-rfqs"){open("seller-bulk-order-inquiry","")}}
    row!=null&&current=="detail"->{Line(t("অর্ডার","Order"),row.orderNumber);Line(t("নিজস্ব চালান","Own shipment"),row.shipmentId,"seller-picking-shipment-"+row.shipmentId);Line(t("অবস্থা","Status"),shipState(row.status,l));Picking(l,row.lines.orEmpty());Line(t("নিজের পণ্যমূল্য","Own recorded goods"),decimals(row.sellerGoodsSubtotal,l));Line(t("চালানের ভাড়া","Recorded freight"),decimals(row.recordedFreight,l));row.recordedShippingMethod?.let{Line(t("সরবরাহ পদ্ধতি","Recorded shipping method"),it)}
      Line(t("অর্ডারের অর্থপ্রদানের তথ্য","Parent payment evidence"),when(row.paymentGate){"parent_marked_paid"->t("অর্ডারে পরিশোধিত চিহ্ন আছে; বিক্রেতার নিষ্পত্তি নয়।","Parent marked paid, not seller settlement.");"unpaid_cod_recorded"->t("অপরিশোধিত ক্যাশ অন ডেলিভারি নির্দেশনা।","Unpaid cash-on-delivery instruction.");else->t("পরবর্তী ধাপের জন্য অর্থপ্রদান নিশ্চিত নয়।","Payment condition not ready for progression.")});val addr=row.originalDestination;Line(t("অর্ডারের সময়ের ঠিকানা","Destination captured at order"),addr?.let{listOfNotNull(it.companyName,it.contactName,it.addressLine1,it.addressLine2,it.upazila,it.city,it.district,it.postalCode,it.country).filter{v->v.isNotBlank()}.distinct().joinToString(", ")}?:t("মূল ঠিকানা নথিভুক্ত নেই","Original destination unavailable"))
      if(row.status in setOf("pending","confirmed"))Link(t("এই চালান বাতিলের শর্ত দেখুন","Review cancellation terms"),"shipment-cancel"){vm.select(row.ref(),"cancel")}
      Link(t("এই চালানের কেস","Cases for this shipment"),"shipment-cases"){open("seller-order-disputes","orderId="+Uri.encode(row.orderId)+"&shipmentId="+Uri.encode(row.shipmentId))}}
    row!=null&&current=="milestone"->{Line(t("নিজের চালান","Own shipment"),row.shipmentId);Picking(l,row.lines.orEmpty());val next=row.nextMilestone
      if(next==null)Text(when(row.nextMilestoneUnavailable){"payment_not_ready"->t("অর্থপ্রদানের শর্ত পূরণ হয়নি।","The recorded payment condition is not ready.");"original_picking_unconfirmed"->t("মূল পণ্য বা প্যাক নিশ্চিত নয়।","Original picking identity or pack is missing.");else->t("আর কোনো বিক্রেতা ধাপ নেই।","No further seller milestone.")},Modifier.testTag("shipment-next-blocked"))
      else{Line(t("পরবর্তী ধাপ","Next milestone"),shipState(next,l));OutlinedTextField(note,{if(it.length<=500)note=it},label={Text(t("বিক্রেতার মন্তব্য (ঐচ্ছিক)","Seller note (optional)"))},modifier=Modifier.fillMaxWidth().testTag("shipment-note"))
       if(next=="shipped")OutlinedTextField(tracking,{if(it.length<=120)tracking=it},singleLine=true,label={Text(t("চালান নম্বর (ঐচ্ছিক)","Tracking reference (optional)"))},modifier=Modifier.fillMaxWidth().testTag("shipment-tracking"))}
      Text(t("এটি বিক্রেতার তথ্য। স্বাধীন কুরিয়ার স্ক্যান, ক্রেতার গ্রহণ বা অর্থ নিষ্পত্তি নয়।","Seller evidence only, not an independent courier scan, buyer acceptance or settlement."))}
    row!=null&&current=="cancel"->{Line(t("নির্দিষ্ট চালান","Selected shipment"),row.shipmentId);OutlinedTextField(note,{if(it.length<=500)note=it},label={Text(t("বাতিলের কারণ (আবশ্যক)","Cancellation reason (required)"))},modifier=Modifier.fillMaxWidth().testTag("shipment-cancel-reason"));Text(t("সার্ভার মূল স্টক ও ধার্য মূল্য মিলিয়ে পর্যালোচনা দেবে। পর্যালোচনা করলে পরিবর্তন হবে না।","Preview checks stock and the order charge without changing either."))}
    current=="review"->{Line(t("চালান","Shipment"),row?.shipmentId.orEmpty());if(p!=null){Line(t("নির্বাচিত ধাপ","Selected milestone"),shipState(p.from,l)+" → "+shipState(p.to,l));p.proposed.note?.let{Line(t("মন্তব্য","Note"),it)};p.waybillAfter?.let{Line(t("চালান নম্বর","Tracking reference"),it)}}
     if(c!=null){Line(t("বাতিলের কারণ","Reason"),c.reason);for(x in c.stockRestorations){Line(x.originalPicking.productName+" · "+(x.originalPicking.variantSku?:x.originalPicking.recordedSku.orEmpty()),decimals(x.productBefore,l)+" → "+decimals(x.productAfter,l)+" "+pdpUnit(x.purchaseBasis.unit));if(x.optionBefore!=null)Line(t("নির্দিষ্ট বিকল্পের স্টক","Exact option stock"),decimals(x.optionBefore,l)+" → "+decimals(x.optionAfter,l))}
     Line(t("ধার্য মূল্য কমবে","Order charge to reduce"),decimals(c.orderChargeReduction,l));Line(t("অপরিশোধিত নির্দেশনায় প্রভাব","Effect on unpaid instructions"),when(c.pendingInstructionEffect){"none"->t("কোনো নির্দেশনা নেই","No unpaid instruction");"close_unpaid_instructions"->t("অপরিশোধিত নির্দেশনা বন্ধ হবে","Unpaid instructions will close");else->t("অপরিশোধিত নির্দেশনার অঙ্ক কমবে","Unpaid instructions will be reduced")});Line(t("বন্ধ হবে এমন সক্রিয় বরাদ্দ","Active assignments to close"),l.digits(c.activeAssignmentsClosed.toString()));Text(t("কোনো অর্থ ফেরত বা ব্যাংক স্থানান্তর করা হবে না।","No refund or bank transfer will be issued."))}
     Link(t("পরিবর্তন না করে ফিরুন","Back without filing"),"shipment-review-cancel"){vm.backWithin()}}
    }
 }
}
