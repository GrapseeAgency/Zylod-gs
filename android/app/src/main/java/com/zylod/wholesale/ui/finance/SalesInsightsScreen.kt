package com.zylod.wholesale.ui.finance

import android.content.Context
import android.content.SharedPreferences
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
import com.zylod.wholesale.ui.seller.Link
import com.zylod.wholesale.ui.theme.*
import com.zylod.wholesale.ui.wishlist.decimals

@Composable internal fun SalesInsightsScreen(onBack:(()->Unit)?,open:(String,String)->Unit,query:String,panel:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val initial=remember(query){reportWindow(query,"7d")};val vm:SupplierSalesInsightsViewModel=viewModel(key="sales-insights-"+panel){SupplierSalesInsightsViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 var menu by remember(query,panel){mutableStateOf(false)};var dates by remember(query,panel){mutableStateOf(false)}
 DisposableEffect(query,panel){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);fun enter(){vm.read(initial?:EarningsWindow("7d"),initial!=null)}
    val f=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){menu=false;dates=false;enter()}};auth.registerOnSharedPreferenceChangeListener(f);cfg.registerOnSharedPreferenceChangeListener(f);enter();onDispose{auth.unregisterOnSharedPreferenceChangeListener(f);cfg.unregisterOnSharedPreferenceChangeListener(f);vm.leave()}}
 fun back(){if(menu)menu=false else if(dates)dates=false else onBack?.invoke()};BackHandler(onBack!=null){back()}
 val d=s.data;fun go(route:String){menu=false;open(route,rangeArgs(s.chosen))}
 val na=t("মাপা হয়নি","Not measured");val title=t("বিক্রয় বিশ্লেষণ","Sales analytics");val start=d?.period?.from;val end=d?.period?.to
 AuthReferenceFrame(title,if(onBack==null)null else ::back,when{d==null&&s.problem=="login"->t("প্রবেশ করুন","Sign in");d==null->t("আবার দেখুন","Try again");panel=="summary"->t("বিস্তারিত দেখুন","View details");else->t("ফিরে যান","Go back")},{
   when{s.problem=="login"->open("login","");d==null->if(s.problem=="range")dates=true else vm.read(s.chosen);panel=="summary"->go("seller-sales-funnel");else->back()}
 },enabled=!s.busy,busy=s.busy,onMore={menu=true},modifier=Modifier.testTag("sales-insights-"+panel)){
  if(s.problem!=null)Text(when(s.problem){"login"->t("বিক্রেতা অ্যাকাউন্টে প্রবেশ করুন।","Sign in with your seller account.");"denied"->t("অনুমোদিত সরবরাহকারীর হিসাব প্রয়োজন।","An approved supplier account is required.");"range"->t("ঢাকা সময়ে সঠিক সময়সীমা বাছুন।","Choose a valid Dhaka date range.");"limit"->t("অনুরোধ সীমিত; পরে চেষ্টা করুন।","Too many requests. Try later.");else->t("দোকানের তথ্য নিশ্চিত করা যায়নি।","Could not verify this store's records.")},color=MaterialTheme.colorScheme.error,modifier=Modifier.testTag("insights-problem-"+s.problem))
  if(d!=null){val header=when(panel){"funnel"->t("বিক্রয়ের ফানেল","Sales funnel");"traffic"->t("ট্রাফিক উৎস","Traffic sources");"customers"->t("গ্রাহকের সারাংশ","Customer summary");else->rangeName(s.chosen.mode,l)+t(" ব্যবসার ফলাফল"," business results")}
   Text(header,fontWeight=FontWeight.Bold,style=MaterialTheme.typography.titleLarge)
   val range=if(start!=null&&end!=null)l.digits(start+" – "+end)else t("রেকর্ডের সকল তারিখ","All recorded dates")
   val booked=d.bookedGoodsAndFreight
   when(panel){
    "summary"->{Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
       MetricTile(t("দেখা","Views"),na,"sales-views",Modifier.weight(1f)){go("seller-traffic-sources")}
       MetricTile(t("অর্ডার","Orders"),l.digits(d.orderCohort.placedOrders.toString()),"sales-orders",Modifier.weight(1f)){go("seller-sales-funnel")}}
      Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
       MetricTile(t("বুক করা পণ্য ও ভাড়া","Booked goods + freight"),booked.total?.let{"৳"+decimals(it,l)}?:t("অসম্পূর্ণ","Incomplete"),"sales-booked",Modifier.weight(1f)){go("revenue-reports")}
       MetricTile(t("ফেরত চালান","Returned shipments"),l.digits(d.orderCohort.returnedShipments.toString()),"sales-returns",Modifier.weight(1f)){go("seller-sales-funnel")}}
      SellerCountChart(d.daily,l)
      if(booked.total==null)Text(t("নিশ্চিত অংশ: ","Known portion: ")+(booked.knownAmount?.let{"৳"+decimals(it,l)}?:na)+t("; অসম্পূর্ণ চালান: ","; unresolved shipments: ")+l.digits(booked.unknownCount.toString()))
      Text(t("বুক করা মূল্য আদায় করা নগদ বা নিট মুনাফা নয়।","Booked value is not collected cash or net profit."),style=MaterialTheme.typography.bodySmall)
      Link(t("গ্রাহকের সারাংশ","Customer summary"),"insights-customers"){go("seller-customer-insights")}}
    "funnel"->{ReportPoints(t("নিজের দোকানের ধাপ","Own store stages"),listOf(t("দেখা","Views") to na,t("কার্ট","Cart") to na,t("নিশ্চিত অর্ডার","Confirmed orders") to l.digits(d.funnel.confirmedOrders.value.toString()),t("সময়","Period") to range),"insights-funnel-facts")
      Text(t("নিজের চালান এখন নিশ্চিত, অথবা নিশ্চিতকরণের মূল ঘটনা আছে। শুধু পরের অবস্থায় পৌঁছানোকে পুরোনো নিশ্চিতকরণ ধরা হয় না।","Counts distinct orders with a currently confirmed own shipment or a retained confirmation event. Later status alone is not proof of that event."))
      ReportPoints(t("আলাদা হিসাব","Separate counts"),listOf(t("স্থাপিত অর্ডার","Placed orders") to l.digits(d.orderCohort.placedOrders.toString()),t("নিজের চালান","Own shipments") to l.digits(d.orderCohort.placedShipments.toString()),t("বর্তমানে পূরণের পথে থাকা অর্ডার","Orders currently confirmed or in fulfillment") to l.digits(d.funnel.currentlyConfirmedOrInFulfillment.toString()),t("ফেরত চালান","Returned shipments") to l.digits(d.orderCohort.returnedShipments.toString()),t("রূপান্তরের হার","Conversion rate") to na),"insights-different-stages")}
    "traffic"->{ReportPoints(t("ট্রাফিকের প্রমাণ","Traffic evidence"),listOf(t("উৎস","Sources") to na,t("দর্শক","Visitors") to na,t("সময়","Period") to range),"insights-traffic-facts");Text(t("চালানের সংখ্যা বা ক্রেতার ব্যক্তিগত সার্চ থেকে উৎস অনুমান করা হয়নি।","Shipment counts and private buyer searches are not traffic attribution."))}
    "customers"->{ReportPoints(t("নিজের অংশগ্রহণের অর্ডার","Participating orders only"),listOf(t("স্বতন্ত্র ক্রেতা","Distinct buyers") to l.digits(d.customers.uniqueCustomers.toString()),t("সময়সীমায় একাধিক অর্ডার","Multiple orders within period") to l.digits(d.customers.multipleOrdersWithinPeriod.toString()),t("এর আগেও কিনেছেন","Purchased before this range") to (d.customers.purchasedBeforeRange?.let{l.digits(it.toString())}?:t("আগের সময়সীমা নেই","No earlier period")),t("সময়","Period") to range),"insights-customer-facts")
      Text(t("বাতিল নয় এমন পৃথক অর্ডার থেকে গণনা। ক্রেতার পরিচয় বা যোগাযোগের তথ্য দেখানো হয় না।","Distinct non-cancelled orders. Customer identity and contact details are not disclosed."))}
   }
   TextButton({dates=true},Modifier.heightIn(min=48.dp).testTag("insights-range")){Text(range+" · "+t("ঢাকা সময়","Dhaka time"))}
  }
 }
 if(menu)AlertDialog(onDismissRequest={menu=false},title={Text(title)},text={Column{
  TextButton({menu=false;dates=true}){Text(t("সময়সীমা পরিবর্তন","Change period"))}
  if(d!=null)for((route,label) in listOf("seller-sales-funnel" to t("বিক্রয়ের ফানেল","Sales funnel"),"seller-traffic-sources" to t("ট্রাফিক উৎস","Traffic sources"),"seller-customer-insights" to t("গ্রাহকের সারাংশ","Customer summary"))){TextButton({go(route)}){Text(label)}}
 }},confirmButton={TextButton({menu=false}){Text(t("বন্ধ করুন","Close"))}})
 if(dates)AnalysisDates(s.chosen,l,{dates=false}){dates=false;vm.read(it)}
}
