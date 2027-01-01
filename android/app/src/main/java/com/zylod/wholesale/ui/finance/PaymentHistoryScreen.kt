package com.zylod.wholesale.ui.finance
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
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
import com.zylod.wholesale.data.session.SessionManager

internal fun StatementLabels.attemptStatus(s:String?)=when(s){
    "success"->t("সফল","Successful");"pending"->t("অপেক্ষমাণ","Pending");"failed"->t("ব্যর্থ","Failed");"refunded"->t("ফেরত হিসেবে নথিভুক্ত","Marked refunded")
    else->s?:t("নথিভুক্ত নেই","Not recorded")
}
@Composable private fun PaymentFilterRow(label:String,active:Boolean,action:()->Unit){
    Surface(shape=RoundedCornerShape(10.dp),border=BorderStroke(1.dp,if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
        Row(Modifier.fillMaxWidth().clickable(role=Role.RadioButton,onClick=action).heightIn(min=48.dp).padding(horizontal=10.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
            RadioButton(active,null);Text(label)
        }
    }
}
@Suppress("UNUSED_PARAMETER")
@Composable fun PaymentHistoryScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val ctx=LocalContext.current.applicationContext
    val vm:PaymentHistoryViewModel=viewModel(key="payment-register-$pageId"){PaymentHistoryViewModel(ctx)}
    val list by vm.state.collectAsStateWithLifecycle();val selected by vm.record.collectAsStateWithLifecycle()
    val tick by SessionManager.expiredTick.collectAsStateWithLifecycle();val l=statementLabels()
    var panel by rememberSaveable{mutableStateOf("list")};var draft by remember{mutableStateOf(PaymentReadFilters())}
    val rows=list.rows.takeIf{vm.current()}.orEmpty()
    var chosen by rememberSaveable{mutableStateOf<String?>(null)}
    val row=selected.data?.takeIf{vm.current() && it.id==chosen}
    LaunchedEffect(tick){vm.enter()}
    LaunchedEffect(panel,chosen,list.reading,tick){if(panel=="detail" && chosen!=null && vm.current() && selected.id!=chosen)vm.choose(chosen!!)}
    val filters={draft=list.filters;panel="filters"}
    val back:()->Unit={if(panel=="list")onBack?.invoke()else{panel="list";vm.clearSelection()}}
    BackHandler(panel!="list"){back()}
    val valid=ledgerValidDate(draft.from)&&ledgerValidDate(draft.to)&&(draft.from.isBlank()||draft.to.isBlank()||draft.from<=draft.to)
    val scroll=rememberLazyListState()
    var chooseHint by remember{mutableStateOf(false)}
    var window by rememberSaveable {mutableIntStateOf(0)}
    var awaiting by remember {mutableStateOf<PaymentWindowRequest?>(null)}
    val start=(window*20).coerceAtMost(((rows.size-1).coerceAtLeast(0)/20)*20)
    val pageRows=rows.drop(start).take(20)
    LaunchedEffect(awaiting,rows.size,list.reading,list.code,list.next){
        val change=awaiting?.result(rows.size,list.reading,list.code,list.next?.id)?:return@LaunchedEffect
        if(change>=0)window=change
        awaiting=null
    }
    LaunchedEffect(start,list.filters){scroll.scrollToItem(0)}
    fun apply(f:PaymentReadFilters){window=0;awaiting=null;chosen=null;vm.clearSelection();vm.filter(f);panel="list"}
    fun choose(id:String){chooseHint=false;chosen=id;vm.choose(id);panel="detail"}
    val actions:List<Pair<String,()->Unit>> = if(panel=="list")listOf(l.t("পেমেন্ট ফিল্টার","Payment filters") to filters,l.t("আবার পড়ুন","Refresh") to {vm.filter(list.filters)})else emptyList()
    Scaffold(topBar={StatementHeader(l.t("পেমেন্ট ইতিহাস","Payment history"),l,back,actions=actions)},bottomBar={
        Surface{Column(Modifier.fillMaxWidth().padding(horizontal=14.dp,vertical=8.dp)){
            when(panel){
                "filters"->StatementButton(l.t("নির্বাচন করুন","Apply filters"),valid){apply(draft)}
                "detail"->StatementButton(l.t("ফিরে যান","Go back")){back()}
                else->{
                    if(rows.isNotEmpty() && (start>0||rows.size>20||list.next!=null)){
                        val range=l.digits("${start+1}–${start+pageRows.size} / ${list.total}")
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically){
                            TextButton(enabled=start>0 && !list.reading,onClick={awaiting=null;window=start/20-1}){Text(l.t("আগের","Previous"))}
                            Text(range,style=MaterialTheme.typography.labelMedium)
                            TextButton(enabled=!list.reading && (start+20<rows.size||list.next!=null),onClick={
                                if(start+20<rows.size)window=start/20+1 else list.next?.let{position->awaiting=PaymentWindowRequest(start/20+1,position.id);vm.more()}
                            }){Text(l.t("পরের","Next"))}
                        }
                    }
                    StatementButton(l.t("বিস্তারিত","Details"),rows.isNotEmpty()){val id=chosen?.takeIf{ref->pageRows.any{it.id==ref}};if(id!=null)choose(id)else chooseHint=true}
                }
            }
        }}
    }){padding->
        if(panel=="list")LazyColumn(Modifier.fillMaxSize().padding(padding),state=scroll,contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(7.dp)){
            item{Text(l.t("অর্ডারের পেমেন্ট রেকর্ড","Order payment records"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)}
            item{val dates=ledgerDateRange();Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                for((name,action)in listOf(l.t("সকল","All") to {apply(PaymentReadFilters())},l.t("সাম্প্রতিক","Recent") to {apply(PaymentReadFilters(from=dates.first,to=dates.second))},l.t("অন্যান্য","Other filters") to filters)){
                    OutlinedButton(onClick=action,modifier=Modifier.heightIn(min=48.dp)){Text(name)}
                }
            }}
            if(chooseHint)item{StatementNotice(l.t("বিস্তারিত দেখতে তালিকা থেকে একটি পেমেন্ট বেছে নিন।","Choose a payment record from this list to view its details."))}
            items(pageRows,key={it.id!!}){p->
                Surface(shape=RoundedCornerShape(11.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
                    Row(Modifier.fillMaxWidth().clickable(role=Role.Button){choose(p.id!!)}.heightIn(min=58.dp).padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                        Column(Modifier.weight(1f)){Text(p.orderNumber.orEmpty(),fontWeight=FontWeight.Bold);Text(l.ledgerMoney(p.amount,p.currency)+" · "+l.attemptStatus(p.status),style=MaterialTheme.typography.bodySmall)}
                        Text(l.t("দেখুন","View"),color=MaterialTheme.colorScheme.primary)
                    }
                }
            }
            if(list.reading)item{LinearProgressIndicator(Modifier.fillMaxWidth())}
            list.code?.let{code->item{StatementProblem(code,l,vm::retry){openPage("login","")}}}
            if(!list.reading && list.code==null && rows.isEmpty())item{StatementNotice(l.t("এই নির্বাচনে পেমেন্ট রেকর্ড নেই।","No payment records match this selection."));TextButton(onClick=filters,modifier=Modifier.heightIn(min=48.dp)){Text(l.t("ফিল্টার বদলান","Change filters"))}}
        }else if(panel=="filters")Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(l.t("পেমেন্ট ফিল্টার","Payment filters"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
            Text(l.t("অবস্থা","Payment record status"))
            for(status in listOf("","success","pending","failed","refunded"))PaymentFilterRow(if(status=="")l.t("সকল","All")else l.attemptStatus(status),draft.status==status){draft=draft.copy(status=status)}
            Text(l.t("মাধ্যম","Method"));Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(4.dp)){
                for(method in listOf("","cod","wallet","bank_transfer","mobile_banking","card"))FilterChip(selected=draft.method==method,onClick={draft=draft.copy(method=method)},label={Text(if(method=="")l.t("সকল","All")else l.paymentMethod(method)?:method)},modifier=Modifier.heightIn(min=48.dp))
            }
            Text(l.t("নথিভুক্ত পরিশোধের তারিখ (ঢাকা)","Recorded payment date (Dhaka)"))
            for(start in listOf(true,false))OutlinedTextField(value=ledgerDisplayDate(if(start)draft.from else draft.to,l.bn),onValueChange={val x=ledgerLatinDigits(it);if(x.length<=10)draft=if(start)draft.copy(from=x)else draft.copy(to=x)},label={Text(if(start)l.t("শুরু","From")else l.t("শেষ","To"))},placeholder={Text(l.t("বছর-মাস-দিন","YYYY-MM-DD"))},singleLine=true,modifier=Modifier.fillMaxWidth())
            if(!valid)Text(l.t("সঠিক তারিখসীমা দিন।","Enter a valid date range."),color=MaterialTheme.colorScheme.error)
            StatementNotice(l.t("তারিখহীন রেকর্ড তারিখ ফিল্টারে দেখানো হয় না।","Undated records are not included when filtering by a payment date."))
        }else Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(l.t("পেমেন্টের বিবরণ","Payment record details"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
            if(selected.loading || (selected.id!=chosen && list.reading))LinearProgressIndicator(Modifier.fillMaxWidth())
            else if(row==null)StatementProblem(selected.code?:404,l,{chosen?.let(vm::choose)}){openPage("login","")}
            else{
                val no=l.t("নথিভুক্ত নেই","Not recorded")
                StatementSection{
                    for((k,v)in listOf(
                        l.t("অর্ডার","Order") to row.orderNumber.orEmpty(),
                        l.t("পেমেন্ট রেকর্ড আইডি","Payment record ID") to row.id.orEmpty(),
                        l.t("এই পেমেন্টের পরিমাণ","This payment record") to l.ledgerMoney(row.amount,row.currency),
                        l.t("পেমেন্টের অবস্থা","Payment record status") to l.attemptStatus(row.status),
                        l.t("মাধ্যম","Method") to (l.paymentMethod(row.method)?:no),
                        l.t("প্রদত্ত লেনদেন রেফারেন্স","Submitted remittance reference") to (row.transactionId?:no),
                        l.t("নথিভুক্ত পরিশোধের সময় (ঢাকা)","Recorded payment time (Dhaka)") to (l.orderDate(row.paidAt)?:no),
                        l.t("অর্ডারের মোট","Whole order charge") to l.ledgerMoney(row.orderTotal,row.currency),
                        l.t("অর্ডারের পরিশোধ","Order payment status") to l.status(row.orderStatus)
                    )){CompactStatementFact(k,v);HorizontalDivider()}
                }
                StatementNotice(if(row.hasReceipt())l.t("এই রেকর্ডে পেমেন্ট সফল হিসেবে নথিভুক্ত। অর্ডারের মোট আলাদা।","This row records a successful payment. The whole-order charge is separate.")else l.t("এটি সফল পেমেন্টের রসিদ নয়। এই রেকর্ড দেখে আবার পরিশোধ করবেন না।","This is not a successful payment receipt. Do not pay again based on this record."))
                StatementButton(l.t("অর্ডারের বিবরণী","Open order statement")){row.orderId?.let{openPage("order-invoice","orderId="+Uri.encode(it))}}
            }
        }
    }
}
