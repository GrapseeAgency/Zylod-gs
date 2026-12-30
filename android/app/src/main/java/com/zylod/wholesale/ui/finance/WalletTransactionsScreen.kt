package com.zylod.wholesale.ui.finance

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Receipt
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.WalletTransactionDto
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.icons.Icon

@Composable private fun LedgerPill(text:String,selected:Boolean,action:()->Unit){
    Surface(shape=RoundedCornerShape(10.dp),color=if(selected)MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
        border=BorderStroke(1.dp,if(selected)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
        Box(Modifier.clickable(role=Role.Button,onClick=action).heightIn(min=48.dp).padding(horizontal=12.dp),contentAlignment=Alignment.Center){Text(text)}
    }
}
@Composable private fun RegisterRow(row:WalletTransactionDto,l:StatementLabels,expanded:Boolean,open:()->Unit){
    Surface(shape=RoundedCornerShape(11.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
        Row(Modifier.fillMaxWidth().clickable(role=Role.Button,onClick=open).heightIn(min=60.dp).padding(10.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
            val amount=row.amount?:0.0
            Box(Modifier.size(34.dp).background(MaterialTheme.colorScheme.surfaceVariant,RoundedCornerShape(9.dp)),contentAlignment=Alignment.Center){
                Icon(if(amount>0)Icons.Outlined.ArrowDownward else if(amount<0)Icons.Outlined.ArrowUpward else Icons.Outlined.Receipt,null,Modifier.size(18.dp))
            }
            Column(Modifier.weight(1f)){
                Text(l.entryType(row.type),fontWeight=FontWeight.SemiBold)
                Text(l.ledgerMoney(row.amount,row.currency,true),style=MaterialTheme.typography.bodyMedium)
                if(expanded){Text(row.id.orEmpty(),style=MaterialTheme.typography.bodySmall);Text(l.t("পরের ব্যালান্স","Balance after")+": "+l.ledgerMoney(row.balanceAfter,row.currency),style=MaterialTheme.typography.bodySmall)}
            }
            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowRight,l.t("বিস্তারিত","Details"))
        }
    }
}
@Suppress("UNUSED_PARAMETER")
@Composable fun WalletTransactionsScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val ctx=LocalContext.current.applicationContext
    val vm:WalletTransactionsViewModel=viewModel(key="read-wallet-$pageId"){WalletTransactionsViewModel(ctx)}
    val s by vm.state.collectAsStateWithLifecycle()
    val tick by SessionManager.expiredTick.collectAsStateWithLifecycle()
    val l=statementLabels()
    var panel by rememberSaveable{mutableStateOf("home")}
    var draft by remember{mutableStateOf(LedgerFilters())}
    var advanced by remember{mutableStateOf(false)}
    val rows=s.rows.takeIf{vm.isCurrent()}.orEmpty()
    val homeScroll=rememberLazyListState()
    val tableScroll=rememberLazyListState()
    var lastOpened by remember{mutableStateOf<String?>(null)}
    val title=l.t("লেনদেনের ইতিহাস","Transaction history")
    fun filters(){draft=s.filters;advanced=false;panel="filter"}
    fun open(id:String){lastOpened=id;openPage("transaction-detail","id="+Uri.encode(id))}
    fun apply(f:LedgerFilters){vm.filter(f);lastOpened=null;panel="home"}
    val emptyPage=panel!="filter" && !s.loading && s.code==null && rows.isEmpty() && vm.isCurrent()
    val back:()->Unit={if(panel!="home")panel="home" else if(emptyPage && s.filters!=LedgerFilters())apply(LedgerFilters()) else onBack?.invoke()}
    BackHandler(panel!="home" || (emptyPage && s.filters!=LedgerFilters())){back()}
    LaunchedEffect(tick){vm.enter()}
    val actions:List<Pair<String,()->Unit>> = if(panel=="home")listOf(
        l.t("লেনদেন ফিল্টার","Transaction filters") to {filters()},
        l.t("লেনদেনের তালিকা","Transaction list") to {panel="table"},
        l.t("ব্যালান্স","Balance") to {openPage("balance-overview","")},
        l.t("আবার পড়ুন","Refresh") to {vm.filter(s.filters)}
    )else emptyList()
    val valid=ledgerValidDate(draft.from)&&ledgerValidDate(draft.to)&&(draft.from.isBlank()||draft.to.isBlank()||draft.from<=draft.to)
    Scaffold(topBar={StatementHeader(title,l,back,actions=actions)},bottomBar={
        Surface{Box(Modifier.fillMaxWidth().padding(14.dp)){
            when(panel){
                "filter"->StatementButton(l.t("নির্বাচন করুন","Apply filters"),valid){apply(draft)}
                "table"->StatementButton(l.t("ফিরে যান","Go back")){panel="home"}
                else->if(emptyPage)StatementButton(l.t("ফিরে যান","Go back")){back()}
                    else StatementButton(l.t("লেনদেন বিস্তারিত","Transaction details"),rows.isNotEmpty()){val id=lastOpened?.takeIf{seen->rows.any{it.id==seen}};if(id==null)panel="table" else open(id)}
            }
        }}
    }){padding->
        if(panel=="filter")Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(l.t("লেনদেন ফিল্টার","Transaction filters"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text(l.t("ধরন","Type"),style=MaterialTheme.typography.titleSmall)
            for((type,label) in listOf("deposit" to l.t("জমা","Deposit"),"withdrawal" to l.t("উত্তোলন","Withdrawal"),"refund" to l.t("রিফান্ড","Refund"))){
                Surface(shape=RoundedCornerShape(11.dp),border=BorderStroke(1.dp,if(draft.type==type)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                    Row(Modifier.fillMaxWidth().clickable(role=Role.RadioButton){draft=draft.copy(type=if(draft.type==type)"" else type)}.heightIn(min=52.dp).padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                        RadioButton(draft.type==type,onClick=null);Text(label,fontWeight=FontWeight.SemiBold)
                    }
                }
            }
            StatementSection{
                Row(Modifier.fillMaxWidth().clickable(role=Role.Button){advanced=!advanced}.heightIn(min=48.dp).padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically){
                    Text(l.t("সময়","Time"),Modifier.weight(1f));Text(if(draft.from.isBlank()&&draft.to.isBlank())l.t("তারিখ সীমা","Date range") else ledgerDisplayDate(draft.from,l.bn)+" · "+ledgerDisplayDate(draft.to,l.bn))
                }
                HorizontalDivider()
                CompactStatementFact(l.t("অবস্থা","Status"),l.t("নথিভুক্ত","Recorded"))
            }
            TextButton(onClick={advanced=!advanced},modifier=Modifier.heightIn(min=48.dp)){Text(if(advanced)l.t("অতিরিক্ত ফিল্টার বন্ধ করুন","Hide additional filters") else l.t("আরও ফিল্টার","More filters"))}
            if(advanced){
                Text(l.t("অন্য ধরন","Other types"));Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    for(type in listOf("","payment","adjustment","payout","cashback","credit"))LedgerPill(if(type=="")l.t("সকল","All")else l.entryType(type),draft.type==type){draft=draft.copy(type=type)}
                }
            Text(l.t("দিক","Direction"));Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                for((key,label)in listOf("" to l.t("সকল","All"),"credit" to l.t("যোগ","Money in"),"debit" to l.t("বিয়োগ","Money out"),"zero" to l.t("শূন্য","Zero")))LedgerPill(label,draft.direction==key){draft=draft.copy(direction=key)}
            }
            OutlinedTextField(value=draft.search,onValueChange={if(it.length<=160)draft=draft.copy(search=it)},label={Text(l.t("রেফারেন্স বা বিবরণ","Reference or description"))},singleLine=true,modifier=Modifier.fillMaxWidth())
            for(start in listOf(true,false))OutlinedTextField(value=ledgerDisplayDate(if(start)draft.from else draft.to,l.bn),onValueChange={val input=ledgerLatinDigits(it);if(input.length<=10)draft=if(start)draft.copy(from=input)else draft.copy(to=input)},label={Text(if(start)l.t("শুরু (ঢাকা)","From (Dhaka)")else l.t("শেষ (ঢাকা)","To (Dhaka)"))},placeholder={Text(l.t("বছর-মাস-দিন","YYYY-MM-DD"))},singleLine=true,modifier=Modifier.fillMaxWidth())
            if(!valid)Text(l.t("সঠিক তারিখসীমা দিন।","Enter a valid date range."),color=MaterialTheme.colorScheme.error)
            }
            TextButton(onClick={draft=LedgerFilters()},modifier=Modifier.heightIn(min=48.dp)){Text(l.t("ফিল্টার মুছুন","Clear filters"))}
        }else if(emptyPage){
            Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                Text(l.t("লেনদেন নেই","No transactions"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
                Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center){
                    Surface(shape=RoundedCornerShape(18.dp),color=MaterialTheme.colorScheme.primaryContainer){Box(Modifier.size(64.dp),contentAlignment=Alignment.Center){Icon(Icons.Outlined.Info,null,Modifier.size(28.dp),tint=MaterialTheme.colorScheme.primary)}}
                }
                StatementSection{
                    CompactStatementFact(l.t("বার্তা","Message"),l.t("নির্বাচিত সময়ে কোনো লেনদেন নেই।","No wallet entries match this selection."));HorizontalDivider()
                    Row(Modifier.fillMaxWidth().clickable(role=Role.Button){filters()}.heightIn(min=48.dp).padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically){
                        Text(l.t("পদক্ষেপ","Action"),Modifier.weight(1f),style=MaterialTheme.typography.bodySmall);Text(l.t("ফিল্টার বদলান","Change filters"),fontWeight=FontWeight.SemiBold)
                    }
                }
            }
        }else LazyColumn(Modifier.fillMaxSize().padding(padding),state=if(panel=="table")tableScroll else homeScroll,
            contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            item{Text(if(panel=="table")l.t("লেনদেনের তালিকা","Transaction list")else l.t("সকল জমা ও খরচ","Money in and out"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)}
            if(panel=="home")item{Row(Modifier.horizontalScroll(rememberScrollState()).padding(vertical=6.dp),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                val range=ledgerDateRange()
                LedgerPill(l.t("সকল","All"),s.filters==LedgerFilters()){apply(LedgerFilters())}
                LedgerPill(l.t("সাম্প্রতিক","Recent"),s.filters==LedgerFilters(from=range.first,to=range.second)){apply(LedgerFilters(from=range.first,to=range.second))}
                LedgerPill(l.t("অন্যান্য","Other filters"),s.filters!=LedgerFilters() && s.filters!=LedgerFilters(from=range.first,to=range.second)){filters()}
            }}
            if(s.code!=401 && s.code!=403)items(rows,key={it.id!!}){row->RegisterRow(row,l,panel=="table"){open(row.id!!)}}
            if(s.loading)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
            if(s.code!=null)item{val auth=s.code==401||s.code==403
                StatementNotice(if(auth)l.t("নিজের লেনদেন দেখতে প্রবেশ করুন।","Sign in to view your wallet register.")else l.t("লেনদেন পড়া যায়নি।","Could not read the register."))
                StatementButton(if(auth)l.t("প্রবেশ করুন","Sign in")else l.t("আবার চেষ্টা করুন","Retry")){if(auth)openPage("login","")else vm.retry()}
            }
            if(s.next!=null && !s.loading && s.code==null)item{StatementButton(l.t("পুরোনো লেনদেন দেখুন","Load older entries")){vm.more()}}
        }
    }
}
