package com.zylod.wholesale.ui.seller

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.profile.AccountRow
import com.zylod.wholesale.ui.profile.ProfileFact
import com.zylod.wholesale.ui.theme.*
import com.zylod.wholesale.ui.wishlist.decimals

private fun shown(m:SupplierMeasure,l:ZylodLanguage)=m.total?.let{"৳"+decimals(it,l)}?:l.choose("মোট নিশ্চিত নয়","Total not confirmed")
@Composable private fun ConsoleAmount(title:String,m:SupplierMeasure,l:ZylodLanguage){
 ProfileFact(title,shown(m,l));if(m.total==null){val known=m.knownAmount?.let{"৳"+decimals(it,l)}?:l.choose("অজানা","Unknown")
 Text(l.choose("শনাক্ত অংশ: ","Known part: ")+known+" · "+l.choose("অসম্পূর্ণ রেকর্ড: ","Incomplete records: ")+l.digits(m.unknownCount.toString()),style=MaterialTheme.typography.bodySmall)}
}
@Composable private fun ConsoleStats(a:VerifiedConsole,l:ZylodLanguage){
 val t=l::choose;val items=listOf(t("আজকের বুকিং মূল্য","Today's booked value") to shown(a.today.bookedGoodsAndFreight.measure(),l),t("নতুন অর্ডার","New orders") to l.digits(a.today.bookedParentOrders.toString()),t("বিক্রয়াধীন পণ্য","Published listings") to l.digits(a.inventory.publishedListingCount.toString()),t("স্টক সতর্কতা","Stock alerts") to l.digits(a.inventory.stockAlertListingCount.toString()))
 BoxWithConstraints(Modifier.fillMaxWidth().testTag("console-metrics")){val n=if(maxWidth<275.dp||LocalDensity.current.fontScale>=1.6f)1 else 2
 Column(verticalArrangement=Arrangement.spacedBy(8.dp)){items.chunked(n).forEach{pair->Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){pair.forEach{(k,v)->OutlinedCard(Modifier.weight(1f)){Column(Modifier.padding(12.dp)){Text(k,style=MaterialTheme.typography.labelMedium);Spacer(Modifier.height(5.dp));Text(v,fontWeight=FontWeight.Bold)}}}}}}}
}
@Composable private fun ConsoleChartCard(chart:ConsoleChart,l:ZylodLanguage){
 val values=chart.rows;val max=values.mapNotNull{it.total}.maxOrNull()?.coerceAtLeast(0.01)?:1.0
 OutlinedCard(Modifier.fillMaxWidth().testTag("console-chart")){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
   Text(l.choose("গত ৭ দিন","Last seven days"),style=MaterialTheme.typography.titleMedium)
   Text(l.choose("পণ্য ও ভাড়া বুকিং · ঢাকা","Booked goods and freight · Dhaka"),style=MaterialTheme.typography.bodySmall)
   Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(5.dp),verticalAlignment=Alignment.Bottom){values.forEach{r->
     val amount=r.total;val label=l.digits(r.day)+" · "+shown(r.measure(),l)
     Column(Modifier.weight(1f).semantics{contentDescription=label},horizontalAlignment=Alignment.CenterHorizontally){
       Box(Modifier.fillMaxWidth().height(76.dp),contentAlignment=Alignment.BottomCenter){if(amount==null)Text("?",style=MaterialTheme.typography.bodySmall)
         else if(amount==0.0)Spacer(Modifier.fillMaxWidth(.55f).height(1.dp).background(MaterialTheme.colorScheme.outline))
         else Spacer(Modifier.fillMaxWidth(.7f).height((68*(amount/max).coerceIn(0.0,1.0)).toFloat().dp.coerceAtLeast(2.dp)).clip(RoundedCornerShape(topStart=3.dp,topEnd=3.dp)).background(if(r==values.last())MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.primary.copy(alpha=.25f)))}
       Text(l.digits(r.day.takeLast(2)),style=MaterialTheme.typography.labelSmall)
     }
   }}
 }}
}
@Composable fun SellerDashboardScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val uri=remember(query){query.removePrefix("?").let{r->Uri.parse("https://console.invalid/"+if(r.isEmpty())""else"?"+r)}}
 val exact=uri.getQueryParameter("id");val initial=uri.getQueryParameter("view")?:"overview"
 val valid=uri.queryParameterNames.all{it in setOf("id","view")&&uri.getQueryParameters(it).size==1}
 var view by remember(query){mutableStateOf(if(valid)initial else "invalid")};var id by remember(query){mutableStateOf(exact)};var moreMenu by remember{mutableStateOf(false)}
 val vm:VerifiedConsoleViewModel=viewModel(key="verified-supplier-console"){VerifiedConsoleViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 fun start(){vm.enter(view,id)}
 fun show(which:String,selected:String?=null){moreMenu=false;view=which;id=selected}
 DisposableEffect(view,id){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    val fn=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k in setOf("auth_token","native_base_url"))start()}
    auth.registerOnSharedPreferenceChangeListener(fn);cfg.registerOnSharedPreferenceChangeListener(fn);start()
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(fn);cfg.unregisterOnSharedPreferenceChangeListener(fn);vm.leave()}}
 fun back(){when{moreMenu->moreMenu=false;id!=null->show(view);view!="overview"->show("overview");else->onBack?.invoke()}}
 BackHandler(id!=null||view!="overview"||moreMenu){back()}
 val live=vm.live()&&s.owner!=null&&s.view==view&&s.id==id;val a=s.overview.takeIf{live};val list=s.listing.takeIf{live}
 val dates=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val action=when{a==null&&list==null->if(s.problem=="login")t("প্রবেশ করুন","Sign in")else t("আবার পড়ুন","Read again")
    view=="overview"->t("পণ্য পরিচালনা","Manage products");else->t("ফিরে যান","Go back")}
 var startAt by remember(view,id,s.owner){mutableIntStateOf(0)};var jump by remember(view,id){mutableStateOf<Int?>(null)}
 LaunchedEffect(s.busy,s.rows.size){if(!s.busy)jump?.let{if(s.rows.size>it)startAt=it;jump=null}}
 key(view,id){AuthReferenceFrame(t("বিক্রেতার ড্যাশবোর্ড","Seller dashboard"),::back,action,{
    if(a==null&&list==null){if(s.problem=="login")openPage("login","")else start()}else if(view=="overview")openPage("inventory-management","")else back()
 },busy=s.busy,onMore=if(live)({moreMenu=!moreMenu})else null){
   if(moreMenu){AccountRow(t("বিক্রেতার দ্রুত কাজ","Seller shortcuts"),null,"Inventory","console-actions"){show("actions")}
      AccountRow(t("বিক্রেতার বিজ্ঞপ্তি","Seller notices"),null,"Bell","console-notices"){show("notices")}
      AccountRow(t("ব্যবসার সারাংশ বিস্তারিত","Business summary"),null,"Wallet","console-summary"){show("summary")}
      AccountRow(t("এখনকার তথ্য পড়ুন","Refresh records"),null,"RefreshCw","console-refresh"){moreMenu=false;start()}}
   when{
    a==null&&list==null->{if(!s.busy)Text(when(s.problem){"login"->t("নিজের বিক্রেতা ড্যাশবোর্ড দেখতে প্রবেশ করুন।","Sign in to see your seller dashboard.");"role"->t("এই হিসাবটি বিক্রেতার নয়।","This is not a supplier account.");"profile"->t("এই বিক্রেতার নিবন্ধিত ব্যবসার প্রোফাইল নেই।","This supplier has no registered business profile.");"approval"->t("বাজারের অনুমোদন না থাকায় ড্যাশবোর্ড দেখানো হয়নি।","Marketplace approval is required to view this dashboard.");"missing","scope"->t("নির্দিষ্ট রেকর্ড পাওয়া যায়নি।","The selected record was not found.");else->t("এই হিসাবের তথ্য যাচাই করা যায়নি।","This account's records could not be verified.")},Modifier.testTag("console-gate"))
      if(s.problem=="approval"&&s.approval!=null)ProfileFact(t("বাজারের রেকর্ড","Marketplace status"),when(s.approval){"pending","under_review"->t("পর্যালোচনাধীন","Under review");"rejected"->t("গৃহীত হয়নি","Not accepted");else->t("স্থগিত","Suspended")})}
    view=="overview"&&a!=null->{Text(a.supplier.companyName,Modifier.testTag("console-overview"),style=MaterialTheme.typography.titleLarge);ConsoleStats(a,l);ConsoleChartCard(a.chart,l)
      AccountRow(t("অর্ডার","Orders"),null,"Inventory","console-orders"){openPage("seller-order-management","")}
      AccountRow(t("আয়","Earnings"),null,"Wallet","console-income"){show("summary")}
      AccountRow(t("গ্রাহকের প্রশ্ন","Customer inquiries"),l.digits(a.openCustomerInquiries.toString()),"Message","console-inquiries"){openPage("customer-queries","")}
      AccountRow(t("স্টক সতর্কতা","Stock alerts"),l.digits(a.inventory.stockAlertListingCount.toString()),"Inventory","console-stock"){show("alerts")}
      AccountRow(t("চালানের বিজ্ঞপ্তি","Shipment notices"),l.digits(a.shipmentNotices.unread.toString())+t(" অপঠিত"," unread"),"Bell","console-open-notices"){show("notices")}
      Text(t("সর্বশেষ পড়া: ","Snapshot read: ")+(dates.orderDate(a.asOf)?:t("অজানা","Unconfirmed")),style=MaterialTheme.typography.bodySmall)}
    view=="actions"&&a!=null->{Text(t("বিক্রেতার দ্রুত কাজ","Seller shortcuts"),Modifier.testTag("console-shortcuts"),style=MaterialTheme.typography.titleLarge)
      AccountRow(t("পণ্য যোগ","Add product"),t("ফর্ম","Form"),"Inventory","console-add"){openPage("seller-add-product","")}
      AccountRow(t("স্টক","Stock"),null,"Inventory","console-inventory"){openPage("inventory-management","")};AccountRow(t("অর্ডার","Orders"),null,"Inventory","console-orders"){openPage("seller-order-management","")}
      AccountRow(t("বিক্রেতা","Seller"),a.supplier.companyName,"User","console-storefront"){openPage("seller-storefront","supplierId="+Uri.encode(a.supplier.id))}}
    view=="summary"&&a!=null->{Text(t("ব্যবসার সারাংশ বিস্তারিত","Business summary"),Modifier.testTag("console-business"),style=MaterialTheme.typography.titleLarge)
      ConsoleAmount(t("আজকের বুকিং · পণ্য ও ভাড়া","Today's booked goods and freight"),a.today.bookedGoodsAndFreight.measure(),l)
      ProfileFact(t("মূল অর্ডার","Distinct orders"),l.digits(a.today.bookedParentOrders.toString()));ProfileFact(t("আজকের নিজের চালান","Own shipments today"),l.digits(a.today.bookedShipments.toString()))
      ProfileFact(t("অপেক্ষমাণ চালান","Pending shipments"),l.digits(a.pendingShipments.toString()));ConsoleAmount(t("সাত দিনে ওয়ালেটে জমা","Wallet releases in seven days"),a.settlement.weekPostedWalletReleases,l)
      ConsoleAmount(t("অপারেটরের নথিভুক্ত পেআউট","Operator-attested payouts"),a.settlement.weekOperatorAttestedPayouts,l)
      Text(t("এগুলো ব্যাংকে জমার প্রমাণ বা খরচযোগ্য ব্যালান্স নয়।","These records do not establish bank arrival or spendable cash."));AccountRow(t("পূর্ণ আয়ের রিপোর্ট","Full earnings report"),null,"Wallet","console-earnings"){openPage("revenue-reports","")}
      ProfileFact(t("উত্তরহীন প্রকাশ্য পণ্য প্রশ্ন","Unanswered public product questions"),l.digits(a.unansweredPublishedQuestions.toString()));ProfileFact(t("খোলা ক্রেতা জিজ্ঞাসা","Open customer inquiries"),l.digits(a.openCustomerInquiries.toString()))}
    list!=null->{Text(if(view=="alerts")t("মজুত সতর্কতা","Inventory alerts")else t("বিক্রেতার বিজ্ঞপ্তি","Seller notices"),Modifier.testTag("console-"+view),style=MaterialTheme.typography.titleLarge)
      val row=s.rows.singleOrNull().takeIf{id!=null}
      if(row!=null){Text(row.name?:row.title.orEmpty(),Modifier.testTag("console-exact-"+view),fontWeight=FontWeight.Bold)
        if(view=="alerts"){row.sku?.let{ProfileFact("SKU",it)};ProfileFact(t("মজুত","On hand"),decimals(row.stockQuantity,l)+" "+row.unit.orEmpty())
         ProfileFact(t("সতর্কতার সীমা","Alert threshold"),decimals(row.threshold,l)+" "+row.unit.orEmpty());ProfileFact(t("সীমার উৎস","Threshold source"),if(row.thresholdSource=="listing")t("এই পণ্য","This listing")else t("বাজারের ডিফল্ট","Marketplace default"))
         row.purchaseUnit?.let{ProfileFact(t("ক্রয়ের একক","Purchasing unit"),it)}}
        else{Text(row.body.orEmpty());ProfileFact(t("অর্ডার","Order"),row.orderNumber.orEmpty());ProfileFact(t("চালান","Shipment"),row.shipmentId.orEmpty());ProfileFact(t("নথিভুক্ত সময়","Recorded at"),dates.orderDate(row.createdAt)?:t("অজানা","Unconfirmed"))
         ProfileFact(t("পূর্বের পঠিত অবস্থা","Recorded read state"),if(row.isRead==true)t("পঠিত","Read")else t("অপঠিত","Unread"))}}
      else{if(view=="notices"){AccountRow(t("স্টক সতর্কতা","Stock alerts"),null,"Inventory","console-notice-stock"){show("alerts")}
           AccountRow(t("বাজারের যাচাই","Marketplace verification"),null,"User","console-notice-verification"){openPage("supplier-verification-status","")}}
        ProfileFact(t("মিলেছে","Matching records"),l.digits(list.totalMatching.toString()));if(list.totalMatching==0)Text(t("এখন কোনো রেকর্ড নেই।","No records at present."))
        s.rows.drop(startAt).take(20).forEachIndexed{i,v->AccountRow(v.name?:v.title.orEmpty(),if(view=="alerts")decimals(v.stockQuantity,l)+" "+v.unit.orEmpty()else v.orderNumber,if(view=="alerts")"Inventory"else"Bell","console-row-"+i){show(view,v.id)}}
        Row{if(startAt>0)TextButton(onClick={startAt=(startAt-20).coerceAtLeast(0)}){Text(t("আগের","Previous"))}
         if(startAt+20<s.rows.size)TextButton(onClick={startAt+=20},modifier=Modifier.testTag("console-next")){Text(t("পরের","Next"))}else if(s.next!=null)TextButton(onClick={jump=startAt+20;vm.more()},modifier=Modifier.testTag("console-next")){Text(t("আরও দেখুন","More"))}}}}
   }
 }}
}
