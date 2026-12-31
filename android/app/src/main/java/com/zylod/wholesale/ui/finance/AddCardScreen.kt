package com.zylod.wholesale.ui.finance

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

/** 111: no issuer handoff exists. The unavailable state is read-only:
 * no editable number or CVV, local draft, enrollment request, or fake review. */
@Composable
fun AddCardScreen(pageId: String, onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    val l = statementLabels()
    val (vm, state) = cardArchive(pageId) {}
    Column(Modifier.fillMaxSize().testTag("native-card-setup")) {
        StatementHeader(l.t("কার্ড যোগ করুন","Add a card"),l,onBack)
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            Text(l.t("নিরাপদ কার্ড নিবন্ধন","Secure card setup"),style=MaterialTheme.typography.titleLarge)
            when {
                state.busy -> LinearProgressIndicator(Modifier.fillMaxWidth())
                state.issue != null -> ReferenceIssuePanel(state.issue,l,vm::load) { openPage("login","") }
                !vm.isCurrent() -> ReferenceIssuePanel(ReferenceIssue.Login,l,vm::load) { openPage("login","") }
                else -> {
                    StatementSection {
                        StatementFact(l.t("সেবা","Service"),
                            if (state.enrollmentDisabled == true) l.t("অনুমোদিত প্রদানকারী সংযুক্ত নেই","No approved provider configured")
                            else l.t("নিরাপদ নিবন্ধনের পথ যাচাই করা যায়নি","No verified enrollment handoff"))
                    }
                    StatementNotice(l.t("এখানে কার্ডের নম্বর, মেয়াদ বা নিরাপত্তা কোড দেবেন না।","Do not enter a card number, expiry, or security code here."))
                    StatementButton(l.t("পেমেন্ট পদ্ধতি দেখুন","View payment methods")) { openPage("payment-method","") }
                }
            }
        }
    }
}
