package com.zylod.wholesale.ui.finance

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceField
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import kotlin.math.roundToInt

private fun periodText(mode:String,l:ZylodLanguage)=when(mode){
 "month"->l.choose("এই মাস","This month");"7d"->l.choose("৭ দিন","7 days");"30d"->l.choose("৩০ দিন","30 days")
 "custom"->l.choose("তারিখ সীমা","Date range");else->l.choose("সব সময়","All time")
}
private fun evidenceText(e:String,l:ZylodLanguage)=when(e){
 "held_record"->l.choose("আটকে থাকা এসক্রোর রেকর্ড","Held escrow record")
 "released_record"->l.choose("মুক্ত এসক্রোর রেকর্ড","Released escrow record")
 "posted_bdt"->l.choose("ওয়ালেটে পোস্ট হওয়া টাকা","BDT posted to wallet")
 "no_record"->l.choose("এসক্রো বা ওয়ালেট পোস্টিং নেই","No escrow or wallet posting")
 else->l.choose("সব রেকর্ড","All records")
}
private fun settlementText(status:String,l:ZylodLanguage)=when(status){
 "in_escrow"->l.choose("এসক্রোতে আছে","Held in escrow");"evidence_incomplete"->l.choose("প্রমাণ অসম্পূর্ণ","Evidence incomplete")
 "released_to_wallet"->l.choose("ওয়ালেটে পোস্ট হয়েছে","Posted to wallet");"refund_status_recorded"->l.choose("ফেরতের অবস্থা নথিভুক্ত","Refund status recorded")
 "returned_shipments"->l.choose("চালান ফেরত হিসেবে নথিভুক্ত","Shipments recorded returned");"awaiting_reconciliation"->l.choose("হিসাব মিলানো বাকি","Awaiting reconciliation")
 else->l.choose("পেমেন্ট অপেক্ষমাণ","Awaiting payment")
}
@Composable internal fun SellerHeading(text:String,tag:String){Text(text,Modifier.testTag(tag),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
@Composable internal fun SummaryTile(name:String,value:String,modifier:Modifier=Modifier){Surface(modifier,shape=RoundedCornerShape(13.dp),color=MaterialTheme.colorScheme.surface,
 border=androidx.compose.foundation.BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
 Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){Text(name,style=MaterialTheme.typography.bodySmall);Text(value,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)}
}}
@Composable internal fun DailyBars(v:SupplierEarnings,l:ZylodLanguage,labels:StatementLabels){
 val t=l::choose;val rows=v.dailyBooked;val peak=rows.mapNotNull{it.total}.maxOrNull()?.takeIf{it>0}?:1.0
 ProfileCard{
    Text(t("দিনভিত্তিক নথিভুক্ত বিক্রয়","Booked sales by day"),fontWeight=FontWeight.Bold)
    Text(l.digits(v.dailyBookedWindow.from)+" – "+l.digits(v.dailyBookedWindow.to)+" · "+t("ঢাকা","Dhaka"),style=MaterialTheme.typography.bodySmall)
    Row(Modifier.fillMaxWidth().testTag("earnings-daily"),horizontalArrangement=Arrangement.spacedBy(5.dp),verticalAlignment=Alignment.Bottom){
        rows.forEach { day->
            val amount=day.total;val value=if(amount!=null)labels.ledgerMoney(amount,"BDT") else t("মোট অজানা","Total unknown")
            val desc=l.digits(day.day)+" · "+value
            Column(Modifier.weight(1f).semantics{contentDescription=desc},horizontalAlignment=Alignment.CenterHorizontally){
                Box(Modifier.fillMaxWidth().height(65.dp),contentAlignment=Alignment.BottomCenter){
                    if(amount==null)Text("?",color=MaterialTheme.colorScheme.onSurfaceVariant)
                    else if(amount>0)Spacer(Modifier.fillMaxWidth(.65f).height((3+57*(amount/peak).coerceIn(0.0,1.0)).roundToInt().dp).background(MaterialTheme.colorScheme.primary,RoundedCornerShape(topStart=4.dp,topEnd=4.dp)))
                    else HorizontalDivider(modifier=Modifier.fillMaxWidth(.65f))
                }
                Text(l.digits(day.day.takeLast(2)),style=MaterialTheme.typography.labelSmall)
            }
        }
    }
    if(rows.any{it.total==null})Text(t("প্রশ্নচিহ্ন মানে হিসাব অসম্পূর্ণ, শূন্য নয়।","A question mark means evidence is incomplete, not zero."),style=MaterialTheme.typography.bodySmall)
 }
}
@Composable internal fun MeasureRow(title:String,v:SupplierMeasure,l:ZylodLanguage,labels:StatementLabels){
 ProfileFact(title,labels.ledgerMoney(v.total,"BDT"))
 if(v.total==null)Text(l.choose("নিশ্চিত অংশ","Confirmed portion")+": "+labels.ledgerMoney(v.knownAmount,"BDT")+" · "+
    l.digits(v.unknownCount.toString())+" "+l.choose("অসম্পূর্ণ রেকর্ড","unresolved records"),style=MaterialTheme.typography.bodySmall)
}

@Composable internal fun SellerEvidenceScreen(register:Boolean,onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val l=LocalZylodLanguage.current;val t=l::choose;val ctx=LocalContext.current.applicationContext;val labels=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val raw=query.trim().removePrefix("?");val initial=raw.removePrefix("orderId=").takeIf{register && raw.startsWith("orderId=") && Regex("[A-Za-z0-9_-]{1,128}").matches(it)}
 val invalid=raw.isNotEmpty() && initial==null
 val vm:SellerEvidenceViewModel=viewModel(key="supplier-evidence-"+register){SellerEvidenceViewModel(ctx)};val s by vm.state.collectAsStateWithLifecycle()
 var evidence by remember {mutableStateOf("all")};var page by remember(register,query){mutableStateOf("entry")};var mode by remember{mutableStateOf("month")};var from by remember{mutableStateOf("")};var to by remember{mutableStateOf("")};var number by remember{mutableStateOf("")}
 DisposableEffect(vm,query){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token" || k=="native_base_url"){page="entry";number="";from="";to="";vm.enter(register,initial,invalid)}}
    auth.registerOnSharedPreferenceChangeListener(listener);cfg.registerOnSharedPreferenceChangeListener(listener);vm.enter(register,initial,invalid)
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(listener);cfg.unregisterOnSharedPreferenceChangeListener(listener);vm.leave()}}
 val v=s.earnings?.takeIf{vm.live()};val d=s.detail?.takeIf{vm.live()};val window=EarningsWindow(mode,if(mode=="custom")dhakaInput(from) else null,if(mode=="custom")dhakaInput(to) else null)
 fun pickFilter(){val w=s.selection.dates;mode=w.mode;from=w.from.orEmpty();to=w.to.orEmpty();number=s.number.orEmpty();evidence=s.selection.evidence;page="filter"}
 fun back(){when{page!="entry"->page="entry";s.selected!=null && initial==null->vm.closeDetail();else->onBack?.invoke()}}
 fun pickPeriod(){mode=s.window.mode;from=s.window.from.orEmpty();to=s.window.to.orEmpty();page="period"}
 BackHandler(page!="entry" || s.selected!=null){back()}
 fun apply(){when{
    s.problem=="login"->open("login","");s.problem=="role"||s.problem=="scope"->back()
    page=="period"->{if(window.valid()){page="entry";vm.earnings(window)}}
    page=="filter"->{val f=SettlementSelection(evidence,window);if(f.valid()){page="entry";vm.list(number.trim().ifEmpty{null},sel=f)}}
    page=="breakdown"||d!=null->back()
    s.problem!=null->{val key=s.selected;if(key!=null)vm.select(key) else if(register && s.total!=null)vm.list() else if(register)vm.enter(true,initial,invalid) else vm.earnings(s.window)}
    !register && v!=null->open("revenue-reports",s.window.reportQuery())
    register->if(s.rows.size==1)vm.select(s.rows.first().id) else pickFilter()
    else->vm.enter(register,initial,invalid)
 }}
 val action=when{ s.problem=="login"->t("প্রবেশ করুন","Sign in");s.problem=="role"||s.problem=="scope"->t("ফিরে যান","Go back")
    page=="period"||page=="filter"->t("নির্বাচন করুন","Apply selection");page=="breakdown"||d!=null->t("ফিরে যান","Go back")
    s.problem!=null->t("আবার পড়ুন","Read again");register->if(s.rows.size==1)t("বিস্তারিত","Details") else t("অর্ডার খুঁজুন","Find an order")
    else->t("আয়ের রিপোর্ট","Earnings report")}
 AuthReferenceFrame(if(register)t("কমিশনের ইতিহাস","Commission history") else t("আয়ের ড্যাশবোর্ড","Earnings dashboard"),::back,action,::apply,
    enabled=(page!="period"||window.valid())&&(page!="filter"||(window.valid()&&number.trim().length<=190&&!number.any(Char::isISOControl))),busy=s.busy){
    s.problem?.let{Text(when(it){"role"->t("শুধু নিজস্ব সরবরাহকারী প্রোফাইলের হিসাব। ক্রেতার জন্য আয় দেখানো হয় না।","Only an eligible supplier can read their own statement. No buyer earnings are shown.")
        "login"->t("নিজের হিসাব দেখতে প্রবেশ করুন।","Sign in to read your own statement.");"scope"->t("এই লিংকের পরিসর বৈধ নয়।","Invalid statement scope.")
        "missing"->t("এই অর্ডার নিজের বিবরণীতে নেই।","This order does not belong to your statement.");"limited"->t("কিছুক্ষণ পরে আবার পড়ুন।","Wait before checking again.")
        else->t("হিসাব পড়া যায়নি। কোনো অঙ্ক অনুমান করা হয়নি।","Could not read the statement. No amount has been inferred.")},Modifier.testTag("seller-evidence-gate"))}
    when{
        page=="period"->{SellerHeading(t("আয়ের সময়সীমা","Earnings period"),"earnings-period")
            supplierPeriods.forEach{p->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=mode==p,onClick={mode=p},modifier=Modifier.testTag("earnings-period-"+p));Text(periodText(p,l))}}
            if(mode=="custom"){AuthReferenceField(t("শুরুর দিন (ঢাকা)","First day (Dhaka)"),from,{from=it},"YYYY-MM-DD","earnings-from")
                AuthReferenceField(t("শেষ দিন (ঢাকা)","Last day (Dhaka)"),to,{to=it},"YYYY-MM-DD","earnings-to")}
            ProfileFact(t("মুদ্রা","Currency"),t("বাংলাদেশি টাকা","BDT"))}
        page=="breakdown" && v!=null->{SellerHeading(t("আয়ের হিসাব","Earnings breakdown"),"earnings-breakdown")
            ProfileCard{MeasureRow(t("নথিভুক্ত পণ্য ও পরিবহন","Booked goods and freight"),v.bookedGoodsAndFreight,l,labels)
                MeasureRow(t("ওয়ালেটে পোস্ট হওয়া অর্থ","Posted wallet proceeds"),v.postedWalletReleases,l,labels)
                MeasureRow(t("নথিভুক্ত বাহ্যিক পেআউট","Attested external payouts"),v.recordedExternalPayouts,l,labels)
                ProfileFact(t("নিট লাভ বা কমিশন","Net profit or commission"),t("নথিভুক্ত নেই","Not recorded"))}
            Text(t("এখনকার হিসাব, সময়সীমার শেষ দিনের ব্যালান্স নয়।","Current position, not a balance at the end of this period."),fontWeight=FontWeight.Bold)
            ProfileCard{ProfileFact(t("ওয়ালেটের মুদ্রা","Wallet currency"),v.current.walletCurrency?:t("নথিভুক্ত নেই","Not recorded"))
                ProfileFact(t("ক্রেতার হোল্ড","Buyer holds"),labels.ledgerMoney(v.current.buyerHoldBDT,"BDT"));ProfileFact(t("সরবরাহকারীর হোল্ড","Supplier holds"),labels.ledgerMoney(v.current.supplierHoldBDT,"BDT"))
                ProfileFact(t("উপলভ্য টাকা","Spendable BDT"),labels.ledgerMoney(v.current.spendableBDT,"BDT"));MeasureRow(t("সরবরাহকারীর বর্তমান এসক্রো","Current supplier escrow"),v.current.supplierEscrow,l,labels)}
            Text(t("কর্মকর্তার পেআউট নথি ব্যাংকে প্রাপ্তি নিশ্চিত করে না। ফিরতি অর্থ ও কমিশন কেটে নিট লাভ দেখানো হয়নি।","An operator payout record does not confirm bank arrival. Net profit after refunds and fees is not established."))
            AccountRow(t("বিক্রেতার পেআউট","Seller payouts"),null,"AccountBalance","earnings-payout"){open("seller-payouts","")}}
        !register && v!=null->{SellerHeading(t("নির্বাচিত সময়ের বিক্রয় আয়","Sales for the selected period"),"earnings-dashboard")
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){SummaryTile(t("মোট নথিভুক্ত","Booked gross"),labels.ledgerMoney(v.bookedGoodsAndFreight.total,"BDT"),Modifier.weight(1f));SummaryTile(t("বর্তমান এসক্রো","Current escrow"),labels.ledgerMoney(v.current.supplierEscrow.total,"BDT"),Modifier.weight(1f))}
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){SummaryTile(t("ওয়ালেটে পোস্ট","Posted to wallet"),labels.ledgerMoney(v.postedWalletReleases.total,"BDT"),Modifier.weight(1f));SummaryTile(t("অর্ডার / চালান","Orders / shipments"),l.digits(v.bookedOrderCount.toString())+" / "+l.digits(v.bookedShipmentCount.toString()),Modifier.weight(1f))}
            DailyBars(v,l,labels);AccountRow(periodText(v.period.mode,l),t("সময়সীমা বদলান","Change period"),"Schedule","earnings-period-link"){pickPeriod()}
            AccountRow(t("আয়ের হিসাব","Earnings breakdown"),null,"ReceiptLong","earnings-breakdown-link"){page="breakdown"}
            AccountRow(t("কমিশনের ইতিহাস","Commission history"),null,"ReceiptLong","earnings-register"){open("commission-history","")}}
        page=="filter"->{SellerHeading(t("কমিশন ফিল্টার","Commission filters"),"settlement-filter")
            Text(t("নিষ্পত্তির প্রমাণ","Settlement evidence"),fontWeight=FontWeight.Bold)
            settlementEvidence.forEach{e->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=e==evidence,onClick={evidence=e},modifier=Modifier.testTag("settlement-evidence-"+e));Text(evidenceText(e,l))}}
            Text(t("অর্ডারের সর্বশেষ বাতিল না হওয়া নিজস্ব চালানের দিন (ঢাকা)","Date of your latest non-cancelled shipment per order (Dhaka)"),fontWeight=FontWeight.Bold)
            supplierPeriods.forEach{p->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=mode==p,onClick={mode=p},modifier=Modifier.testTag("settlement-period-"+p));Text(periodText(p,l))}}
            if(mode=="custom"){AuthReferenceField(t("শুরুর দিন (ঢাকা)","First day (Dhaka)"),from,{from=it},"YYYY-MM-DD","settlement-from")
                AuthReferenceField(t("শেষ দিন (ঢাকা)","Last day (Dhaka)"),to,{to=it},"YYYY-MM-DD","settlement-to")}
            AuthReferenceField(t("অর্ডার নম্বর (ঐচ্ছিক)","Exact order number (optional)"),number,{number=it},"","settlement-number")
            Text(t("একই অর্ডারে একাধিক প্রমাণ থাকতে পারে। পৃথক কমিশনের খাতা নেই; কোনো প্রমাণ না থাকা মানে বকেয়া নয়।","Evidence types can overlap on an order. No separate commission ledger is recorded. No evidence does not mean unpaid."))}
        register && d!=null->{SellerHeading(t("কমিশনের বিস্তারিত","Commission details"),"settlement-detail")
            ProfileCard{ProfileFact(t("রেফারেন্স","Order reference"),d.orderNumber);ProfileFact(t("চালান","Shipments"),l.digits(d.shipmentCount.toString()))
                ProfileFact(t("নথিভুক্ত বিক্রয়","Booked gross"),labels.ledgerMoney(d.grossAmount,"BDT"));ProfileFact(t("কমিশনের হার ও অঙ্ক","Commission rate and amount"),t("নথিভুক্ত নেই","Not recorded"))
                ProfileFact(t("হিসাবের অবস্থা","Statement status"),settlementText(d.status,l));ProfileFact(t("মিলে যাওয়া ওয়ালেট প্রাপ্তি","Matched wallet proceeds"),if(d.postedProceeds.recordCount==0 && d.netPayout==0.0)t("পোস্টিং নথিভুক্ত নেই","No posting recorded") else labels.ledgerMoney(d.netPayout,"BDT"))}
            ProfileCard{MeasureRow(t("আটকে থাকা এসক্রো","Held escrow"),d.heldEscrow,l,labels);MeasureRow(t("মুক্ত এসক্রো","Released escrow"),d.releasedEscrow,l,labels);MeasureRow(t("ওয়ালেট পোস্টিং","Wallet postings"),d.postedProceeds,l,labels)}
            Text(t("অর্ডার পরিশোধিত হওয়া আর আপনার ওয়ালেটে টাকা পোস্ট হওয়া এক নয়। ব্যাংকে পৌঁছানো নিশ্চিত নয়।","A paid order is not a wallet posting. Bank arrival is not confirmed."))
            d.walletEntryId?.let { id->AccountRow(t("ওয়ালেট লেনদেনের বিস্তারিত","Wallet transaction details"),id,"ReceiptLong","settlement-ledger"){open("transaction-detail","id="+Uri.encode(id))} }}
        register && vm.live() && s.selected==null && s.total!=null->{SellerHeading(t("বিক্রয় কমিশনের রেকর্ড","Sales commission records"),"settlement-archive")
            Text(t("অর্ডারভিত্তিক নিষ্পত্তির বিবরণ। আলাদা কমিশন বা হার নথিভুক্ত নেই।","Order settlement statements. No separate commission or fee rate is recorded."))
            AccountRow(t("কমিশন ফিল্টার","Commission filters"),listOfNotNull(evidenceText(s.selection.evidence,l),periodText(s.selection.dates.mode,l),s.number).joinToString(" · "),"ManageSearch","settlement-filter-link"){pickFilter()}
            if(s.selection.dates.mode=="custom")Text(l.digits(s.selection.dates.from.orEmpty())+" – "+l.digits(s.selection.dates.to.orEmpty())+" · "+t("ঢাকা","Dhaka"))
            ProfileFact(t("অর্ডার / চালান","Orders / shipments"),l.digits(s.total.toString())+" / "+l.digits(s.shipments.toString()))
            ProfileFact(t("মিলে যাওয়া চালানগুলোর মোট মূল্য","Booked gross across matching shipments"),
                labels.ledgerMoney(s.gross?.takeIf{com.zylod.wholesale.ui.wallet.walletMinor(it)!=null},"BDT"))
            if(s.total==0)Text(t("কোনো মিল পাওয়া যায়নি।","No matching statements."))
            s.rows.forEachIndexed{i,row->AccountRow(row.orderNumber,labels.ledgerMoney(row.grossAmount,"BDT")+" · "+settlementText(row.status,l),"ReceiptLong","settlement-row-"+i){vm.select(row.id)}}
            if(s.next!=null)OutlinedButton(onClick={vm.list(more=true)},enabled=!s.busy){Text(t("আরও অর্ডার","More orders"))}}
    }
 }
}
