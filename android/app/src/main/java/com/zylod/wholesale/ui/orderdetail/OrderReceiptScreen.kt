package com.zylod.wholesale.ui.orderdetail

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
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
import com.zylod.wholesale.ui.finance.*
import com.zylod.wholesale.ui.home.ZylodMark

/** 069: the authorized commercial order receipt, not evidence that money moved.
 * Identifiers are retained for navigation; financial rows never go into saved state. */
@Composable
fun OrderReceiptScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    val ctx=LocalContext.current.applicationContext
    val reference=remember(query){
        RouteQueryHelper.queryParam(query,"orderId").ifBlank{RouteQueryHelper.queryParam(query,"id")}
            .ifBlank{query.takeIf{it.isNotBlank() && '=' !in it && '&' !in it}?.let{raw->Uri.decode(raw)}.orEmpty()}
    }
    val supplier=remember(query){RouteQueryHelper.queryParam(query,"statementScope")=="supplier"}
    val vm:InvoiceDetailViewModel=viewModel(key="commercial-order-receipt"){InvoiceDetailViewModel(ctx,receipt=true)}
    val state by vm.state.collectAsStateWithLifecycle()
    val tick by SessionManager.expiredTick.collectAsStateWithLifecycle()
    LaunchedEffect(reference,supplier,tick){vm.load(reference,supplier)}
    val d=state.record?.takeIf{vm.isCurrent(it) && it.matches(reference,supplier)}
    val l=statementLabels()
    var panel by rememberSaveable(reference,supplier,tick){mutableStateOf("receipt")}
    var expanded by rememberSaveable(reference,supplier,tick){mutableStateOf(false)}
    val title=l.t("অর্ডার রসিদ","Order receipt")
    val statusTitle=l.t("রসিদের পেমেন্ট অবস্থা","Receipt payment status")
    val shareTitle=l.t("রসিদ শেয়ার","Share receipt")
    val back:(()->Unit)?=if(panel=="receipt")onBack else {{panel="receipt"}}
    BackHandler(panel!="receipt"){panel="receipt"}
    fun open(page:String){
        d?.let{openPage(page,"orderId="+Uri.encode(it.id)+(if(it.documentType=="supplier_order_statement")"&statementScope=supplier" else ""))}
    }
    Scaffold(topBar={StatementHeader(title,l,back)},bottomBar={
        if(d!=null)Surface{Box(Modifier.fillMaxWidth().padding(14.dp)){
            StatementButton(when(panel){
                "status"->l.t("ফিরে যান","Go back")
                "share"->l.t("পর্যালোচনা শেষ","Finish review")
                else->l.t("ইনভয়েস দেখুন","View invoice")
            }){if(panel=="receipt")open("order-invoice")else panel="receipt"}
        }}
    }){insets->
        key(panel){
            LazyColumn(Modifier.fillMaxSize().padding(insets),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                when{
                    reference.isBlank()->item{
                        Text(l.t("কোনো অর্ডার বেছে নেওয়া হয়নি।","No order selected."))
                        StatementButton(l.t("আমার অর্ডার","My orders")){openPage("buyer-orders","")}
                    }
                    state.loading->item{CircularProgressIndicator(Modifier.size(24.dp))}
                    d==null->item{StatementProblem(state.error?:404,l,{vm.load(reference,supplier)}){openPage("login","")}}
                    panel=="status"->{
                        item{Text(statusTitle,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
                        item{StatementSection{
                            StatementFact(l.t("অর্ডার","Order"),d.orderNumber)
                            StatementFact(l.t("নথিভুক্ত মোট","Recorded total"),l.money(d.grandTotal))
                            l.paymentMethod(d.paymentMethod)?.let{StatementFact(l.t("পেমেন্ট পদ্ধতি","Payment method"),it)}
                            for((k,v)in l.paymentFacts(d)){HorizontalDivider();StatementFact(k,v)}
                        }}
                    }
                    panel=="share"->{
                        item{Text(shareTitle,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
                        item{StatementSection{
                            StatementFact(l.t("ফাইল","File"),d.invoiceNumber)
                            HorizontalDivider()
                            StatementFact(l.t("ব্যক্তিগত তথ্য","Private information"),l.t("অর্ডার, পণ্য ও টাকার পরিমাণ শেয়ার হবে। প্রাপক বেছে নেওয়ার আগে ফাইলটি দেখে নিন।","The file contains order, item and amount details. Review it before choosing a recipient."))
                        }}
                        item{ReceiptLink(l.t("ইনভয়েস দেখুন","View invoice")){open("order-invoice")}}
                        item{ReceiptLink(l.t("পিডিএফ পর্যালোচনা ও সংরক্ষণ","Review and save PDF")){open("order-invoice-download")}}
                    }
                    else->{
                        item{StatementSection{
                            Column(Modifier.fillMaxWidth().padding(14.dp),horizontalAlignment=Alignment.CenterHorizontally){
                                ZylodMark(Modifier.size(40.dp))
                                Text("Zylod",style=MaterialTheme.typography.titleLarge,color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Black)
                                Text(l.t("অর্ডারের পেমেন্ট ও পণ্য বিবরণ","Order payment and item details"),style=MaterialTheme.typography.bodyMedium)
                            }
                            StatementFact(l.t("অর্ডার","Order"),d.orderNumber)
                        }}
                        items(d.items.size){i->val line=d.items[i]
                            StatementSection{StatementFact(line.originalItem?.productName?:line.productName?:line.name?:l.t("অর্ডার লাইন","Order line"),l.money(line.total))}
                        }
                        item{StatementSection{
                            StatementFact(l.t("অন্তর্ভুক্ত পরিবহন খরচ","Included freight"),l.money(d.freightEvidence?.includedAmount?:d.shipping))
                            if((d.freightEvidence?.separateShipments?:0)>0)StatementFact(l.t("আলাদা পরিবহন, মোটে নেই","Separate freight, excluded"),l.qty(d.freightEvidence?.separateShipments?.toDouble())+l.t(" চালান"," shipment(s)"))
                            if(d.freightEvidence==null)StatementFact(l.t("পরিবহনের শর্ত","Freight terms"),l.t("আলাদা খরচ যাচাই করা যায়নি","Separate freight not verified"))
                            StatementFact(l.t("নথিভুক্ত মোট","Recorded total"),l.money(d.grandTotal))
                            StatementFact(l.t("পেমেন্ট","Payment"),l.status(d.paymentStatus))
                        }}
                        item{ReceiptLink(statusTitle){panel="status"}}
                        item{ReceiptLink(shareTitle){panel="share"}}
                        item{ReceiptLink(if(expanded)l.t("বিস্তারিত বন্ধ করুন","Hide details")else l.t("পণ্য ও সরবরাহের বিস্তারিত","Item and delivery details")){expanded=!expanded}}
                        if(expanded){
                            val facts=l.facts(d)
                            items(facts.size){i->StatementFact(facts[i].first,facts[i].second)}
                            l.paymentMethod(d.paymentMethod)?.let{method->item{StatementFact(l.t("পেমেন্ট পদ্ধতি","Payment method"),method)}}
                            l.orderDate(d.date)?.let{date->item{StatementFact(l.t("অর্ডারের তারিখ (ঢাকা)","Order date (Dhaka)"),date)}}
                            d.shippingAddress?.let{a->val fields=listOfNotNull(a.businessName,a.address,a.city,a.district,a.country).filter{it.isNotBlank()}
                                if(fields.isNotEmpty())item{StatementFact(l.t("সরবরাহের ঠিকানা","Delivery address"),fields.joinToString(", "))}
                            }
                        }
                        item{Text(l.t("এটি অর্ডারের বাণিজ্যিক রসিদ। এটি মূসক চালান বা পূর্ণ পরিশোধের প্রমাণ নয়।","Commercial order receipt, not a statutory VAT invoice or proof of full payment."),style=MaterialTheme.typography.bodySmall)}
                    }
                }
            }
        }
    }
}

@Composable private fun ReceiptLink(label:String,onClick:()->Unit){
    OutlinedButton(onClick=onClick,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(label)}
}
