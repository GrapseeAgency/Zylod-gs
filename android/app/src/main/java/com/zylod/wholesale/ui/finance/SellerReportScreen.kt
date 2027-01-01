package com.zylod.wholesale.ui.finance

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.auth.AuthReferenceFrame
import com.zylod.wholesale.ui.profile.*
import com.zylod.wholesale.ui.theme.*
import kotlinx.coroutines.*

@Composable internal fun SellerReportScreen(onBack:(()->Unit)?,open:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose;val labels=remember(l){StatementLabels(l==ZylodLanguage.Bengali)}
 val w=remember(query){reportScope(query)};val vm:SellerEvidenceViewModel=viewModel(key="reviewed-supplier-report"){SellerEvidenceViewModel(ctx)};val state by vm.state.collectAsStateWithLifecycle()
 var panel by remember(w){mutableStateOf("summary")};var prepared by remember(w){mutableStateOf<SupplierEarnings?>(null)};var outcome by remember(w){mutableStateOf("")}
 val scope=rememberCoroutineScope()
 val writer=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")){uri->
    val snap=prepared;prepared=null
    if(uri==null){outcome="cancel"} else if(snap==null || w==null || !vm.exportCurrent(snap)){outcome="changed"} else scope.launch{
        outcome=try {withContext(Dispatchers.IO){
            val bytes=supplierReportCsv(snap,w).toByteArray(Charsets.UTF_8)
            check(vm.exportCurrent(snap));val stream=ctx.contentResolver.openOutputStream(uri,"wt")?:error("document unavailable")
            stream.use { check(vm.exportCurrent(snap));it.write(bytes) }
        };"saved"}catch(e:CancellationException){throw e}catch(_:Exception){"error"}
    }
 }
 DisposableEffect(vm,w){val auth=ZylodApp.instance.securePrefs;val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE)
    val start={vm.enter(false,badScope=w==null,initialWindow=w?:EarningsWindow("month"))}
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){prepared=null;outcome="";panel="summary";start()}}
    auth.registerOnSharedPreferenceChangeListener(listener);cfg.registerOnSharedPreferenceChangeListener(listener);start()
    onDispose{auth.unregisterOnSharedPreferenceChangeListener(listener);cfg.unregisterOnSharedPreferenceChangeListener(listener);vm.leave()}}
 val v=state.earnings?.takeIf{vm.live()&&w!=null&&it.valid(w)}
 fun back(){if(panel!="summary")panel="summary" else onBack?.invoke()}
 BackHandler(panel!="summary"){back()}
 val action=when{state.problem=="login"->t("প্রবেশ করুন","Sign in");state.problem=="scope"||state.problem=="role"||panel!="summary"->t("ফিরে যান","Go back")
    v==null->t("আবার পড়ুন","Read again");else->t("পেআউট দেখুন","View payouts")}
 AuthReferenceFrame(t("আয়ের রিপোর্ট","Revenue report"),::back,action,{
    when{state.problem=="login"->open("login","");state.problem=="scope"||state.problem=="role"||panel!="summary"->back()
        v==null->vm.enter(false,badScope=w==null,initialWindow=w?:EarningsWindow("month"));else->open("seller-payouts","")}
 },busy=state.busy){
    if(v==null && !state.busy)Text(when(state.problem){"login"->t("নিজের রিপোর্ট দেখতে প্রবেশ করুন।","Sign in to read your own report.")
        "role"->t("শুধু নিজের সরবরাহকারী প্রোফাইলের রিপোর্ট দেখা যাবে।","An eligible supplier profile is required.")
        "scope"->t("নির্বাচিত সময়সীমা বৈধ নয়।","Invalid report period.");else->t("এই সময়ের রিপোর্ট পড়া যায়নি।","This report could not be read.")},Modifier.testTag("seller-report-gate"))
    if(v!=null)when(panel){
        "detail"->{SellerHeading(t("আয়ের বিস্তারিত","Earnings details"),"seller-report-detail");ProfileCard{
            MeasureRow(t("বুকিংয়ের পণ্য ও পরিবহন","Booked goods and freight"),v.bookedGoodsAndFreight,l,labels)
            MeasureRow(t("ওয়ালেটে পোস্ট","Wallet proceeds"),v.postedWalletReleases,l,labels)
            MeasureRow(t("নথিভুক্ত বাহ্যিক পেআউট","Attested external payouts"),v.recordedExternalPayouts,l,labels)
            ProfileFact(t("ফি ও কর","Fees and tax"),t("পৃথক হিসাব নথিভুক্ত নেই","No separate reconciliation"))
            ProfileFact(t("ফেরত","Refunds"),t("সরবরাহকারীভিত্তিক মিলিত মোট নেই","No reconciled supplier total"))
            ProfileFact(t("নিট লাভ","Net profit"),t("নিশ্চিত নয়","Not established"))
        }}
        "file"->{SellerHeading(t("আর্থিক প্রতিবেদন","Financial report"),"seller-report-file")
            ProfileCard{ProfileFact(t("সময়","Period"),if(v.period.from==null)t("সব সময়","All time") else l.digits(v.period.from)+" – "+l.digits(v.period.to.orEmpty()))
                ProfileFact(t("ফাইল","File"),t("বর্তমান যাচাইকৃত তথ্যের CSV কপি","CSV copy of this authenticated statement"))}
            Text(t("এটি স্থানীয় হিসাবের কপি, প্রকাশিত কর ইনভয়েস বা ব্যাংকের বিবৃতি নয়। অজানা মোট ফাঁকা থাকবে।","This local summary is not an issued tax invoice or bank statement. Unconfirmed totals remain blank."))
            OutlinedButton(onClick={if(vm.exportCurrent(v)){prepared=v;outcome="";writer.launch("Zylod-revenue-"+(v.period.mode)+".csv")}},enabled=prepared==null,
                modifier=Modifier.testTag("seller-report-save")){Text(t("CSV কপি সংরক্ষণ","Save CSV copy"))}
            when(outcome){"saved"->Text(t("নির্বাচিত স্থানে কপি সংরক্ষিত।","Copy saved to the chosen location."));"cancel"->Text(t("সংরক্ষণ বাতিল।","Save cancelled."))
                "changed","error"->Text(t("কপি লেখা যায়নি। বর্তমান অ্যাকাউন্ট ও রিপোর্ট আবার দেখুন।","Copy was not saved. Recheck your account and report."))}
            AccountRow(t("পেআউট দেখুন","View payouts"),null,"AccountBalance","report-file-payouts"){open("seller-payouts","")}}
        "invoice"->{SellerHeading(t("কর ইনভয়েস","Tax invoices"),"seller-report-tax")
            Text(t("নিজের অর্ডার নির্বাচন করে প্রকাশিত নথির অবস্থা দেখুন। বিক্রয় রিপোর্টকে কর ইনভয়েস হিসেবে ব্যবহার করবেন না।","Select one of your own orders to check its issued documents. A sales report is not a tax invoice."))
            AccountRow(t("নিজের চালান দেখুন","View own supplier statements"),t("অর্ডার ও প্রকাশনার অবস্থা নির্বাচন","Select order and check issue status"),"ReceiptLong","report-issued"){open("seller-tax-invoices","")}}
        else->{SellerHeading(t("আয় ও ব্যয়ের সারাংশ","Revenue and expense summary"),"seller-report-summary")
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){SummaryTile(t("মোট নথিভুক্ত বিক্রয়","Booked sales"),labels.ledgerMoney(v.bookedGoodsAndFreight.total,"BDT"),Modifier.weight(1f));SummaryTile(t("কমিশন","Commission"),t("নথিভুক্ত নেই","Not recorded"),Modifier.weight(1f))}
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){SummaryTile(t("রিফান্ড","Refunds"),t("পৃথক মোট নেই","No reconciled total"),Modifier.weight(1f));SummaryTile(t("নিট লাভ","Net profit"),t("নিশ্চিত নয়","Not established"),Modifier.weight(1f))}
            DailyBars(v,l,labels)
            AccountRow(t("আয়ের বিস্তারিত","Earnings details"),null,"ReceiptLong","report-details-link"){panel="detail"}
            AccountRow(t("আর্থিক প্রতিবেদন","Financial report"),null,"ReceiptLong","report-file-link"){panel="file"}
            AccountRow(t("কর ইনভয়েস","Tax invoices"),null,"ReceiptLong","report-tax-link"){panel="invoice"}}
    }
 }
}
