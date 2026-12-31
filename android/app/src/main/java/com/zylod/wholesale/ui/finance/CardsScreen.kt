package com.zylod.wholesale.ui.finance

import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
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
import com.zylod.wholesale.data.api.CardDto

@Composable
internal fun cardArchive(pageId: String, onSessionChange: () -> Unit): Pair<CardsViewModel, CardArchive> {
    val ctx = LocalContext.current.applicationContext
    val vm: CardsViewModel = viewModel(key = "card-reference-$pageId") { CardsViewModel(ctx) }
    val state by vm.state.collectAsStateWithLifecycle()
    val changed by rememberUpdatedState(onSessionChange)
    DisposableEffect(vm) {
        ctx.getSharedPreferences(FinanceCacheKeys.PREFS,android.content.Context.MODE_PRIVATE).edit().remove(FinanceCacheKeys.CARDS).apply()
        val prefs = ZylodApp.instance.securePrefs
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
            if (key == "auth_token") { changed(); vm.load() }
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        vm.load()
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return vm to state
}

@Composable internal fun ReferenceIssuePanel(issue: ReferenceIssue, l: StatementLabels, retry: () -> Unit, login: () -> Unit) {
    val message = when (issue) {
        ReferenceIssue.Login -> l.t("কার্ডের রেকর্ড দেখতে আপনার অ্যাকাউন্টে প্রবেশ করুন।","Sign in to view your card references.")
        ReferenceIssue.Permission -> l.t("এই রেকর্ড দেখার অনুমতি নেই।","You do not have permission to view this record.")
        ReferenceIssue.Limit -> l.t("অনেকবার অনুরোধ করা হয়েছে। একটু পরে আবার দেখুন।","Too many requests. Try reading again later.")
        ReferenceIssue.Changed -> l.t("রেকর্ডটি বদলেছে। সরানোর আগে নতুন তথ্য দেখে নিন।","The record changed. Read the current information before removing it.")
        ReferenceIssue.Unconfirmed -> l.t("সরানোর ফল নিশ্চিত নয়। আরেকবার না পাঠিয়ে বর্তমান তালিকা দেখুন।","Removal is unconfirmed. Read the current list instead of submitting again.")
        ReferenceIssue.Read -> l.t("বর্তমান রেকর্ড পড়া যায়নি।","The current records could not be read.")
    }
    StatementNotice(message)
    if (issue == ReferenceIssue.Login) StatementButton(l.t("প্রবেশ করুন","Sign in"), action = login)
    else StatementButton(l.t("আবার পড়ুন","Read again"), action = retry)
}

@Composable
fun CardsScreen(pageId: String, onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    val l = statementLabels()
    var detail by remember { mutableStateOf<String?>(null) }
    var review by remember { mutableStateOf<CardDto?>(null) }
    val (vm, state) = cardArchive(pageId) { detail = null; review = null }
    val selected = detail?.let { id -> state.rows.singleOrNull { it.id == id } }?.takeIf { vm.isCurrent() }
    val listState = rememberLazyListState()
    val subState = rememberLazyListState()
    LaunchedEffect(state, detail) {
        if (!state.busy && selected == null) { detail = null; review = null }
    }
    val back: () -> Unit = {
        if (review != null) review = null else if (detail != null) detail = null else onBack?.invoke()
    }
    BackHandler(review != null || detail != null) { back() }
    Column(Modifier.fillMaxSize().testTag("native-cards-register")) {
        StatementHeader(l.t("ক্রেডিট ও ডেবিট কার্ড","Credit and debit cards"), l, back)
        LazyColumn(state = if (selected == null) listState else subState,
            contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            when {
                state.busy -> item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
                state.issue != null -> item { ReferenceIssuePanel(state.issue, l, vm::load) { openPage("login","") } }
                !vm.isCurrent() -> item { ReferenceIssuePanel(ReferenceIssue.Login,l,vm::load) { openPage("login","") } }
                selected == null -> {
                    item {
                        Text(l.t("সংরক্ষিত কার্ডসমূহ","Saved card references"), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        StatementNotice(l.t("এগুলো আগের নথি, পেমেন্টের মাধ্যম নয়।","These are historical references, not payment instruments."))
                    }
                    if (state.rows.isEmpty()) item { Box(Modifier.testTag("card-reference-empty")){StatementNotice(l.t("সংরক্ষিত কার্ডের রেকর্ড নেই।","No saved card references."))} }
                    items(state.rows,key={ it.id!! }) { row ->
                        OutlinedCard(onClick = { detail = row.id }, modifier = Modifier.fillMaxWidth().heightIn(min=56.dp).testTag("card-reference-"+row.id)) {
                            Column(Modifier.padding(14.dp)) {
                                Text(row.brand?.takeIf(String::isNotBlank) ?: l.t("কার্ডের রেকর্ড","Card reference"), fontWeight = FontWeight.SemiBold)
                                Text(maskedCardLabel(row.last4,l.bn))
                                if (row.isDefault) Text(l.t("পছন্দের রেকর্ড","Preferred reference"))
                            }
                        }
                    }
                    item { StatementButton(l.t("কার্ড যোগ করার তথ্য","Card setup information")) { openPage("add-card","") } }
                }
                review == null -> {
                    item { Text(l.t("সংরক্ষিত কার্ডের বিবরণ","Saved reference details"), style=MaterialTheme.typography.titleLarge) }
                    item { StatementSection {
                        StatementFact(l.t("কার্ড","Card"),maskedCardLabel(selected.last4,l.bn))
                        StatementFact(l.t("নেটওয়ার্ক","Network"),selected.brand?.takeIf(String::isNotBlank) ?: l.t("নথিভুক্ত নেই","Not recorded"))
                        selected.expiry?.takeIf { Regex("(0[1-9]|1[0-2])/[0-9]{2}").matches(it) }?.let {
                            StatementFact(l.t("নথিভুক্ত মেয়াদ","Recorded expiry"),ledgerDisplayDate(it,l.bn))
                        }
                        StatementFact(l.t("অবস্থা","Status"),l.t("পেমেন্টের জন্য ব্যবহারযোগ্য নয়","Not usable for checkout"))
                    } }
                    item { OutlinedButton(onClick = { review = selected },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("card-review-remove")) { Text(l.t("সরানোর পর্যালোচনা","Review removal")) } }
                }
                else -> {
                    item { Text(l.t("কার্ড সরানোর পর্যালোচনা","Review card removal"), style=MaterialTheme.typography.titleLarge) }
                    item { StatementSection {
                        StatementFact(l.t("নির্বাচিত রেকর্ড","Selected reference"),maskedCardLabel(selected.last4,l.bn))
                        StatementFact(l.t("পেমেন্টের ওপর প্রভাব","Effect on payments"),l.t("কোনো পেমেন্ট বদলাবে না","No payments will change"))
                    } }
                    item { StatementNotice(l.t("শুধু এই সংরক্ষিত রেকর্ডটি সরানো হবে। ব্যাংকের কার্ড বন্ধ হবে না।","Only this saved reference will be removed. The bank card will not be cancelled.")) }
                    item { Button(onClick={review?.let(vm::remove);review=null},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("card-confirm-remove"),
                        colors=ButtonDefaults.buttonColors(containerColor=MaterialTheme.colorScheme.error)) { Text(l.t("রেকর্ড সরান","Remove reference")) } }
                    item { OutlinedButton(onClick={review=null},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("card-cancel-remove")) { Text(l.t("বাতিল করুন","Cancel")) } }
                }
            }
        }
    }
}
