package com.zylod.wholesale.ui.finance

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.theme.LocalZylodLanguage

@Composable internal fun statementLabels():StatementLabels {
    val bn=LocalZylodLanguage.current.code=="bn"
    return remember(bn){StatementLabels(bn)}
}
@Composable internal fun StatementHeader(title:String,l:StatementLabels,back:(()->Unit)?,more:(()->Unit)?=null,actions:List<Pair<String,()->Unit>> = emptyList()){
    var menu by remember(title){mutableStateOf(false)}
    Column{
        Row(Modifier.fillMaxWidth().heightIn(min=54.dp).padding(horizontal=6.dp),verticalAlignment=Alignment.CenterVertically){
            if(back!=null)IconButton(onClick=back){Icon(Icons.AutoMirrored.Outlined.ArrowBack,l.t("ফিরুন","Back"))}
            Text(title,Modifier.weight(1f).padding(horizontal=8.dp),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            if(actions.isNotEmpty())Box{
                IconButton(onClick={menu=true}){Icon(Icons.Outlined.MoreHoriz,l.t("আরও বিকল্প","More options"))}
                DropdownMenu(expanded=menu,onDismissRequest={menu=false}){
                    actions.forEach{(label,action)->DropdownMenuItem(text={Text(label)},onClick={menu=false;action()})}
                }
            }
            if(more!=null)IconButton(onClick=more){Icon(Icons.Outlined.MoreHoriz,l.t("ফিল্টার","Filters"))}
        }
        HorizontalDivider()
    }
}
@Composable internal fun StatementButton(text:String,enabled:Boolean=true,action:()->Unit){
    // Put the accessible name on the actionable Button itself. A tall
    // virtualized register can expose the child Text without its actionable
    // parent. Avoid duplicate TalkBack text and keep Material's enabled/role.
    Button(onClick=action,enabled=enabled,shape=RoundedCornerShape(10.dp),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).semantics{contentDescription=text}){
        Text(text,Modifier.clearAndSetSemantics{})
    }
}
@Composable internal fun StatementFact(key:String,value:String){
    Row(Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=12.dp),horizontalArrangement=Arrangement.spacedBy(10.dp)){
        Text(key,Modifier.weight(1f),style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value,Modifier.weight(1f),style=MaterialTheme.typography.bodyMedium,fontWeight=FontWeight.SemiBold,textAlign=androidx.compose.ui.text.style.TextAlign.End)
    }
}
@Composable internal fun StatementSection(content:@Composable ColumnScope.()->Unit){
    Surface(shape=RoundedCornerShape(12.dp),color=MaterialTheme.colorScheme.surface,border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant)){
        Column(Modifier.fillMaxWidth(),content=content)
    }
}
@Composable internal fun StatementProblem(code:Int,l:StatementLabels,retry:()->Unit,login:()->Unit){
    Column(Modifier.fillMaxWidth().padding(vertical=10.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
        Text(when(code){401->l.t("বিবরণী দেখতে প্রবেশ করুন।","Sign in to view statements.");403->l.t("এই বিবরণী দেখার অনুমতি নেই।","This statement is not available for this account.");404->l.t("অর্ডারটি পাওয়া যায়নি।","Order not found.");429->l.t("কিছুক্ষণ পরে আবার চেষ্টা করুন।","Please wait before retrying.");else->l.t("বিবরণী লোড করা যায়নি।","Could not load the statement.")})
        if(code!=403 && code!=404)TextButton(onClick=if(code==401)login else retry){Text(if(code==401)l.t("প্রবেশ করুন","Sign in") else l.t("আবার চেষ্টা করুন","Retry"))}
    }
}

@Suppress("UNUSED_PARAMETER")
@Composable fun InvoicesScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val ctx=LocalContext.current.applicationContext
    val seller=pageId=="seller-tax-invoices"
    val vm:InvoicesViewModel=viewModel(key="commercial-archive-$pageId"){InvoicesViewModel(ctx,seller)}
    val s by vm.state.collectAsStateWithLifecycle()
    val tick by SessionManager.expiredTick.collectAsStateWithLifecycle()
    val l=statementLabels()
    var panel by rememberSaveable {mutableStateOf("list")}
    var selected by rememberSaveable{mutableStateOf<String?>(null)}
    var needsChoice by remember{mutableStateOf(false)}
    var draft by rememberSaveable{mutableStateOf("all")}
    val scroll=rememberLazyListState()
    val selectedRow=s.rows.find{it.id==selected}
    val detailVm:InvoiceDetailViewModel=viewModel(key="commercial-archive-record-$pageId"){InvoiceDetailViewModel(ctx)}
    val detail by detailVm.state.collectAsStateWithLifecycle()
    var detailStarted by remember(panel,selected,tick){mutableStateOf(false)}
    LaunchedEffect(panel,selected,tick){
        if(panel=="record" && selected!=null){detailVm.load(selected!!,seller);detailStarted=true}
    }
    val record=detail.record?.takeIf{detailStarted && detailVm.isCurrent(it) && it.matches(selected.orEmpty(),seller)}
    LaunchedEffect(tick){vm.enter()}
    val back:()->Unit={if(panel!="list")panel="list" else onBack?.invoke()}
    BackHandler(enabled=panel!="list"){panel="list"}
    val title=if(seller)l.t("সরবরাহকারীর চালান","Supplier statements")else l.t("ইনভয়েস পরিচালনা","Invoice management")
    val chooseFilter={draft=s.status;panel="filter"}
    fun open(id:String,page:String){openPage(page,"orderId="+Uri.encode(id)+(if(seller)"&statementScope=supplier" else ""))}
    val actions:List<Pair<String,()->Unit>> = if(panel=="list")listOf(
        l.t("ফিল্টার","Filters") to chooseFilter,
        l.t("চালান নতুন করে পড়ুন","Refresh statements") to {vm.refresh()}
    )else emptyList()
    Scaffold(topBar={StatementHeader(title,l,back,actions=actions)},bottomBar={
        Surface{Box(Modifier.fillMaxWidth().padding(14.dp)){
            when(panel){
                "filter"->StatementButton(l.t("নির্বাচন করুন","Apply filter")){selected=null;vm.filter(draft,s.recent);panel="list"}
                "record"->StatementButton(l.t("ফিরে যান","Go back")){panel="list"}
                else->StatementButton(l.t("ইনভয়েস দেখুন","View invoice")){
                    // Keep one stable accessible action. Changing the color
                    // to selected while Android still exposed the old
                    // disabled action trapped a real tall supplier register.
                    // Validate the active owner row again instead of opening
                    // an arbitrary or no-longer-visible invoice.
                    if(selectedRow!=null && s.error!=401 && s.error!=403){needsChoice=false;panel="record"}
                    else needsChoice=true
                }
            }
        }}
    }){insets->
        if(panel=="filter"){
            Column(Modifier.fillMaxSize().padding(insets).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(l.t("ইনভয়েস ফিল্টার","Invoice filters"),style=MaterialTheme.typography.titleLarge)
                Text(l.t("অর্ডারের পরিশোধ","Order payment status"))
                for(filter in listOf("all","awaiting_payment","paid","partial","refunded")){
                    val titleText=if(filter=="all")l.t("সকল","All")else l.status(if(filter=="awaiting_payment")"unpaid" else filter)
                    Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,if(draft==filter)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                        Row(Modifier.fillMaxWidth().clickable(role=Role.RadioButton){draft=filter}.heightIn(min=52.dp).padding(10.dp),verticalAlignment=Alignment.CenterVertically){
                            RadioButton(selected=draft==filter,onClick=null);Spacer(Modifier.width(10.dp));Text(titleText)
                        }
                    }
                }
                StatementSection{StatementFact(l.t("সময়","Period"),if(s.recent)l.t("গত ৩০ দিন","Last 30 days")else l.t("সব তারিখ","All dates"));HorizontalDivider();StatementFact(l.t("ব্যবসা","Business"),if(seller)l.t("আপনার চালান","Your shipments")else l.t("এই অ্যাকাউন্ট","This account"))}
            }
        }else if(panel=="record" && record==null){
            Column(Modifier.fillMaxSize().padding(insets).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Text(l.t("ইনভয়েস রেকর্ড","Invoice record"),style=MaterialTheme.typography.titleLarge)
                if(!detailStarted || detail.loading)CircularProgressIndicator(Modifier.size(24.dp))
                else StatementProblem(detail.error?:404,l,{detailVm.load(selected.orEmpty(),seller)}){openPage("login","")}
            }
        }else if(panel=="record" && record!=null){
            Column(Modifier.fillMaxSize().padding(insets).verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Text(l.t("ইনভয়েস রেকর্ড","Invoice record"),style=MaterialTheme.typography.titleLarge)
                StatementSection{
                    StatementFact(l.t("অর্ডার","Order"),record.orderNumber);HorizontalDivider()
                    StatementFact(l.t("নথি","Document"),record.invoiceNumber);HorizontalDivider()
                    StatementFact(l.t("নথিভুক্ত মোট","Recorded total"),l.money(record.grandTotal));HorizontalDivider()
                    StatementFact(l.t("অর্ডারের পরিশোধ","Order payment"),l.status(record.paymentStatus));HorizontalDivider()
                    StatementFact(l.t("ইস্যু করা মূল ফাইল","Issued original"),l.issuedFile(record))
                }
                Text(l.t("এটি বাণিজ্যিক বিবরণী, মূসক চালান নয়।","Commercial statement, not a statutory VAT invoice."))
                OutlinedButton(onClick={open(record.id,"order-invoice")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(l.t("বিবরণী দেখুন","Open statement"))}
                OutlinedButton(onClick={open(record.id,"order-receipt")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(l.t("অর্ডার রসিদ","Order receipt"))}
                OutlinedButton(onClick={open(record.id,"order-invoice-download")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(l.t("বিবরণীর কপি সংরক্ষণ","Save statement copy"))}
            }
        }else LazyColumn(state=scroll,modifier=Modifier.fillMaxSize().padding(insets),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            item{Text(l.t("অর্ডার ও ব্যবসার চালান","Order and business statements"),style=MaterialTheme.typography.titleLarge)}
            item{Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                FilterChip(selected=!s.recent && s.status=="all",onClick={selected=null;vm.filter("all",false)},label={Text(l.t("সকল","All"))})
                FilterChip(selected=s.recent,onClick={selected=null;vm.filter("all",true)},label={Text(l.t("সাম্প্রতিক","Recent"))})
                FilterChip(selected=s.status!="all",onClick=chooseFilter,label={Text(l.t("অন্যান্য","Other"))})
            }}
            if(s.recent)item{Text(l.t("গত ৩০ দিন, ঢাকা সময়","Last 30 days, Dhaka time"),style=MaterialTheme.typography.bodySmall)}
            if(needsChoice && s.rows.isNotEmpty())item{StatementNotice(l.t("বিস্তারিত দেখতে একটি চালান বেছে নিন।","Choose a statement from the list to see its details."))}
            items(s.rows,key={it.id}){row->
                val active=row.id==selected
                Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant)){
                    Row(Modifier.fillMaxWidth().selectable(selected=active,role=Role.RadioButton,onClick={selected=row.id;needsChoice=false}).heightIn(min=60.dp).padding(12.dp).testTag("statement-archive-row"),verticalAlignment=Alignment.CenterVertically){
                        RadioButton(selected=active,onClick=null);Spacer(Modifier.width(12.dp));Column{
                            Text(row.invoiceNumber,style=MaterialTheme.typography.bodyMedium,fontWeight=FontWeight.Bold)
                            Text(l.money(row.grandTotal)+" · "+l.status(row.paymentStatus),style=MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
            if(s.loading)item{CircularProgressIndicator(Modifier.padding(10.dp).size(24.dp))}
            if(s.error!=null && s.rows.isNotEmpty())item{Text(l.t("আগে পড়া চালান দেখানো হচ্ছে। সর্বশেষ তথ্য পড়তে আবার চেষ্টা করুন।","Showing previously read statements. Retry to read current records."))}
            s.error?.let{code->item{StatementProblem(code,l,vm::retry){openPage("login","")}}}
            if(!s.loading && s.error==null && s.rows.isEmpty())item{Text(l.t("এই নির্বাচনে কোনো চালান নেই।","No statements match this selection."),Modifier.padding(12.dp))}
            if(!s.loading && s.next!=null && s.error==null)item{TextButton(onClick=vm::more,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(l.t("পুরোনো চালান দেখুন","Load older statements"))}}
        }
    }
}
