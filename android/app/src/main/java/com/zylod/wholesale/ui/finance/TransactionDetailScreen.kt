package com.zylod.wholesale.ui.finance

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.home.ZylodMark

@Composable fun TransactionDetailScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val ctx=LocalContext.current.applicationContext
    val id=remember(query){transactionIdFromQuery(query).orEmpty()}
    val vm:TransactionDetailViewModel=viewModel(key="wallet-read-$pageId"){TransactionDetailViewModel(ctx)}
    val state by vm.state.collectAsStateWithLifecycle()
    val tick by SessionManager.expiredTick.collectAsStateWithLifecycle()
    val l=statementLabels()
    var panel by rememberSaveable(id){mutableStateOf("detail")}
    LaunchedEffect(id,tick){vm.load(id)}
    var note by remember(id,tick){mutableStateOf(vm.issueFor(id))}
    var invalid by remember(id,tick){mutableStateOf(false)}
    val row=state.row?.takeIf{vm.current(it,id)}
    val back:()->Unit={if(panel!="detail")panel="detail" else onBack?.invoke()}
    BackHandler(panel!="detail"){panel="detail"}
    val actions:List<Pair<String,()->Unit>> = if(row!=null && panel=="detail")listOf(
        l.t("লেনদেনের রেফারেন্স","Transaction reference") to {panel="reference"},
        l.t("লেনদেন নিয়ে সমস্যা","Problem with this entry") to {panel="issue"}
    )else emptyList()
    Scaffold(topBar={StatementHeader(l.t("লেনদেনের বিস্তারিত","Transaction details"),l,back,actions=actions)},bottomBar={
        Surface{Box(Modifier.fillMaxWidth().padding(14.dp)){
            when(panel){
                "issue"->StatementButton(l.t("পরবর্তী ধাপ","Next step"),row!=null){
                    val selected=row
                    val key=if(selected!=null && vm.current(selected,id))WalletIssueHandoff.prepare(id,note,SessionManager.token(),com.zylod.wholesale.data.api.ServerConfig.cached(ctx))else null
                    if(key==null)invalid=true else openPage("submit-ticket","walletDraft="+key)
                }
                "reference"->StatementButton(l.t("ফিরে যান","Go back")){panel="detail"}
                else->StatementButton(l.t("পেমেন্ট ইতিহাস","Payment history")){openPage("payment-history","")}
            }
        }}
    }){padding->
        key(panel,id){Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(state.loading)LinearProgressIndicator(Modifier.fillMaxWidth())
            else if(row==null){
                val c=state.code
                StatementNotice(when(c){401,403->l.t("নিজের লেনদেন দেখতে প্রবেশ করুন।","Sign in to read your wallet entry.");404->l.t("লেনদেনটি পাওয়া যায়নি।","Entry not found.");else->l.t("লেনদেনের নথি পড়া যায়নি।","Could not read this wallet entry.")})
                StatementButton(if(c==401||c==403)l.t("প্রবেশ করুন","Sign in")else if(c==404)l.t("লেনদেনের ইতিহাস","Transaction history")else l.t("আবার চেষ্টা করুন","Retry")){
                    when(c){401,403->openPage("login","");404->openPage("transaction-history","");else->vm.load(id)}
                }
            }else if(panel=="issue"){
                Text(l.t("লেনদেন নিয়ে সমস্যা","Problem with this entry"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
                StatementSection{CompactStatementFact(l.t("রেফারেন্স","Reference"),row.id!!);HorizontalDivider();CompactStatementFact(l.t("পথ","Next destination"),l.t("সহায়তা টিকিট ফর্ম","Support ticket form"))}
                OutlinedTextField(value=note,onValueChange={if(vm.editIssue(id,it)){note=it;invalid=false}},label={Text(l.t("সমস্যার বিবরণ","Problem description"))},isError=invalid,minLines=3,modifier=Modifier.fillMaxWidth())
                if(invalid)Text(l.t("২০–২০০০ অক্ষরে সমস্যাটি লিখুন।","Describe the issue in 20–2000 characters."),color=MaterialTheme.colorScheme.error)
                StatementNotice(l.t("এই ফর্মে নিরাপদ সংযুক্তি পাঠানোর ব্যবস্থা নেই। পিন, ব্যাংক নম্বর বা পরিচয়পত্র দেবেন না।","Secure attachments are unavailable here. Do not include a PIN, bank number or identity document."))
                StatementNotice(l.t("পরের ধাপে খসড়া পর্যালোচনা করুন। নিজে জমা না দেওয়া পর্যন্ত টিকিট তৈরি হয় না।","Review the draft next. No ticket is created unless you submit it."))
            }else{
                val ref=panel=="reference"
                if(ref)Text(l.t("লেনদেনের রেফারেন্স","Transaction reference"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
                val unknown=l.t("নথিভুক্ত নেই","Not recorded")
                val status=l.t("নথিভুক্ত","Recorded")
                val facts=buildList{
                    if(ref)add(l.t("আইডি","ID") to row.id!!)
                    add(l.t("পরিমাণ","Amount") to l.ledgerMoney(row.amount,row.currency,true))
                    if(row.currency==null)add(l.t("লেনদেনের মুদ্রা","Posting currency") to l.t("মূল লেনদেনে নথিভুক্ত নেই","Not recorded on the original posting"))
                    add(l.t("ধরন","Type") to l.entryType(row.type))
                    if(!ref){add(l.t("তারিখ (ঢাকা)","Date (Dhaka)") to (l.orderDate(row.createdAt)?:unknown));add(l.t("মাধ্যম","Method") to (l.paymentMethod(row.paymentMethod?.takeIf{row.currency!=null})?:unknown))}
                    add(l.t("অবস্থা","Wallet posting") to status)
                    if(!ref)add(l.t("রেফারেন্স","Reference") to row.referenceNumber!!)
                    add(l.t("পরের ব্যালান্স","Balance after entry") to l.ledgerMoney(row.balanceAfter,row.currency))
                }
                StatementSection{
                    if(!ref)Column(Modifier.fillMaxWidth().padding(12.dp),horizontalAlignment=Alignment.CenterHorizontally){
                        ZylodMark(Modifier.size(34.dp));Text("Zylod",fontWeight=FontWeight.Black,style=MaterialTheme.typography.titleMedium)
                        Text(l.t("লেনদেন","Transaction")+" "+row.id,style=MaterialTheme.typography.bodySmall)
                    }
                    facts.forEach{(k,v)->HorizontalDivider();CompactStatementFact(k,v)}
                }
                if(!ref){
                    val evidence=row.evidence
                    val attested=row.currency=="BDT"&&evidence?.basis=="operator_attested_payout"
                    StatementNotice(if(attested)l.t("অপারেটরের নথিতে বাহ্যিক নিষ্পত্তি নিশ্চিত।","External payout attested in an operator record.")else l.t("ওয়ালেটের হিসাব নিজে থেকে ব্যাংকে টাকা পৌঁছানোর প্রমাণ নয়।","A wallet posting alone does not prove an external bank transfer arrived."))
                    StatementSection{
                        CompactStatementFact(l.t("ফি","Fee"),l.ledgerMoney(row.fee,row.currency))
                        if(attested){evidence?.maskedBeneficiary?.let{HorizontalDivider();CompactStatementFact(l.t("প্রাপক (আংশিক গোপন)","Beneficiary (masked)"),it)};l.orderDate(evidence?.settledAt)?.let{HorizontalDivider();CompactStatementFact(l.t("নথিভুক্ত নিষ্পত্তির সময়","Recorded settlement time"),it)}}
                    }
                }
            }
        }}
    }
}
