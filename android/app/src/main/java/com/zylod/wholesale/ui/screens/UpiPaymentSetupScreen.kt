package com.zylod.wholesale.ui.screens

import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.paychoice.*

data object UpiPaymentSetupPageMeta : NativePageMeta() {
    override val pageId = "upi-payment-setup"
    override val title = "ডিজিটাল পেমেন্ট সেটআপ"
    override val category = "Account & Profile"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "স্থানীয় ম্যানুয়াল পদ্ধতির উপলভ্যতা দেখুন। এটি অ্যাকাউন্ট সংযোগ নয়।"
    override val tabHint = ""
    override val bullets = listOf(summary)
    override val related = listOf(NativePageLink("payment-method","পেমেন্ট পদ্ধতি"))
}

/** Disabled enrollment never requests mobile numbers, UPI IDs, OTPs or PINs.
 * The separate manual-receiving capability is read through the ordinary
 * checkout API and is NOT authorization for a specific transfer. */
@Composable
fun UpiPaymentSetupScreen(onBack: (() -> Unit)?, openPage: (String,String) -> Unit, query: String) {
    val ctx = LocalContext.current.applicationContext
    val vm: OrdinaryPaymentViewModel = viewModel(key="native-109-digital-setup") { OrdinaryPaymentViewModel(ctx,false) }
    val state by vm.state.collectAsStateWithLifecycle()
    val l = statementLabels()
    var panel by rememberSaveable { mutableStateOf("root") }
    var draft by rememberSaveable { mutableStateOf<String?>(null) }
    val session = ZylodApp.instance.securePrefs
    DisposableEffect(vm) {
        val change = SharedPreferences.OnSharedPreferenceChangeListener { _,k ->
            if (k == "auth_token") { panel="root";draft=null;vm.load() }
        }
        session.registerOnSharedPreferenceChangeListener(change); vm.load()
        onDispose { session.unregisterOnSharedPreferenceChangeListener(change) }
    }
    val methods = state.options?.takeIf { vm.isCurrentSession() }?.manual
    val available = ManualRail.entries.filter { it.configured(methods?.bKash, methods?.Nagad) }
    val selected = available.singleOrNull { it.key == draft }
    val name: (ManualRail) -> String = { if (it == ManualRail.Bkash) l.t("বিকাশ","bKash") else l.t("নগদ","Nagad") }
    val back = { if(panel!="root") { panel="root";draft=null } else onBack?.invoke(); Unit }
    BackHandler(panel!="root"){back()}
    Scaffold(topBar={ StatementHeader(l.t("ডিজিটাল পেমেন্ট সেটআপ","Digital payment setup"),l,back) },
        bottomBar={ if (methods!=null && state.issue==null && !state.busy) {
            Surface { Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(14.dp)) {
                when(panel) {
                    "review" -> StatementButton(l.t("নির্বাচিত পদ্ধতি পর্যালোচনা করুন","Review selected method"),selected!=null) {
                        selected?.let { openPage("payment-method",it.reviewQuery) }
                    }
                    "unavailable" -> StatementButton(l.t("পেমেন্ট পদ্ধতি দেখুন","View payment methods")) { openPage("payment-method","") }
                    else -> StatementButton(l.t("স্থানীয় পদ্ধতি দেখুন","View local methods")) { panel=if(available.isEmpty()) "unavailable" else "review" }
                }
            } }
        } }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(15.dp).testTag("native-digital-setup"),
            verticalArrangement=Arrangement.spacedBy(12.dp)) {
            val issue=state.issue
            when {
                state.busy -> LinearProgressIndicator(Modifier.fillMaxWidth())
                issue!=null || methods==null -> ReferenceIssuePanel(when(issue){
                    MethodIssue.Login -> ReferenceIssue.Login; MethodIssue.Buyer -> ReferenceIssue.Permission
                    MethodIssue.Limit -> ReferenceIssue.Limit; else -> ReferenceIssue.Read
                }, l,vm::load){ openPage("login","") }
                panel=="unavailable" -> {
                    Text(l.t("এই ব্যবস্থা এখন সমর্থিত নয়","This service is not supported"),style=MaterialTheme.typography.titleLarge)
                    StatementNotice(if(available.isEmpty()) l.t("ম্যানুয়াল মোবাইল পেমেন্ট গ্রহণের কোনো পদ্ধতিও এখন কনফিগার করা নেই।","No manual mobile receiving method is configured either.")
                        else l.t("অনুমোদিত ইউপিআই সেবা নেই। স্থানীয় ম্যানুয়াল পেমেন্ট আলাদা।","No approved UPI service. Local manual payments are separate."))
                }
                panel=="review" -> {
                    Text(l.t("স্থানীয় মাধ্যম নির্বাচন","Select a local method"),style=MaterialTheme.typography.titleLarge)
                    StatementNotice(l.t("শুধু নির্দেশনা পর্যালোচনা করবেন। এতে অ্যাকাউন্ট যুক্ত হবে না, টাকাও পাঠানো হবে না।","This only reviews instructions. It does not link a wallet or send money."))
                    ManualRail.entries.forEach { rail ->
                        val enabled=rail in available
                        Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,if(selected==rail)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                            Row(Modifier.fillMaxWidth().selectable(selected==rail,enabled=enabled,role=Role.RadioButton,onClick={draft=rail.key})
                                .heightIn(min=56.dp).padding(12.dp).testTag("manual-review-"+rail.key),verticalAlignment=Alignment.CenterVertically){
                                RadioButton(selected==rail,null,enabled=enabled);Spacer(Modifier.width(10.dp))
                                Column {
                                    Text(name(rail),fontWeight=FontWeight.SemiBold)
                                    Text(if(enabled) l.t("ম্যানুয়াল পেমেন্ট গ্রহণ কনফিগার করা আছে","Manual receiving is configured") else l.t("প্রাপক কনফিগার করা নেই","No receiving destination configured"))
                                }
                            }
                        }
                    }
                }
                else -> {
                    Text(l.t("বাংলাদেশে সমর্থিত পেমেন্ট মাধ্যম","Payment methods in Bangladesh"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                    DigitalFact(l.t("মাধ্যম","Method"),available.joinToString(" / "){name(it)}.ifEmpty{l.t("কোনো স্থানীয় প্রাপক নেই","No local receiving method")})
                    DigitalFact(l.t("মোবাইল নম্বর","Mobile number"),l.t("অ্যাকাউন্ট সংযোগ নেই; নম্বর দেবেন না","No account linking; do not enter a number"))
                    DigitalFact(l.t("যাচাই","Verification"),l.t("প্রদানকারীর অনুমোদিত সংযোগ চালু নেই","Approved provider setup is not available"))
                    DigitalFact(l.t("ইউপিআই","UPI"),l.t("এই অ্যাপে সমর্থিত নয়","Not supported in this app"))
                    TextButton(onClick={panel="unavailable"},modifier=Modifier.heightIn(min=48.dp)){Text(l.t("কেন যুক্ত করা যাচ্ছে না?","Why can’t I link an account?"))}
                }
            }
        }
    }
}
@Composable private fun DigitalFact(label:String,value:String) {
    Column(verticalArrangement=Arrangement.spacedBy(6.dp)){
        Text(label,fontWeight=FontWeight.SemiBold)
        OutlinedCard(modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(10.dp)){
            Text(value,Modifier.fillMaxWidth().heightIn(min=44.dp).padding(12.dp),color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
