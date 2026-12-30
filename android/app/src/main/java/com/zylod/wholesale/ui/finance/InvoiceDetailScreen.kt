package com.zylod.wholesale.ui.finance

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ui.home.ZylodMark
import com.zylod.wholesale.data.api.CommercialDocument
import com.zylod.wholesale.data.session.SessionManager
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** 056/070: the full statement, reviewed PDF and system actions share one
 * account-scoped read. Reopening this page never issues or pays an invoice. */
@Composable fun InvoiceDetailScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val ctx=LocalContext.current
    val scope=rememberCoroutineScope()
    val reference=remember(query){RouteQueryHelper.queryParam(query,"orderId").ifBlank{RouteQueryHelper.queryParam(query,"id")}}
    val supplier=remember(query){RouteQueryHelper.queryParam(query,"statementScope")=="supplier"}
    val vm:InvoiceDetailViewModel=viewModel(key="commercial-document-$pageId"){InvoiceDetailViewModel(ctx.applicationContext)}
    val state by vm.state.collectAsStateWithLifecycle()
    val tick by SessionManager.expiredTick.collectAsStateWithLifecycle()
    val l=statementLabels()
    val download=pageId=="order-invoice-download"
    LaunchedEffect(reference,supplier,tick){vm.load(reference,supplier)}
    val doc=state.record?.takeIf{vm.isCurrent(it) && it.matches(reference,supplier)}
    val title=if(download)l.t("ইনভয়েস ডাউনলোড","Invoice download") else l.t("অর্ডারের ইনভয়েস","Order statement")
    val heading=l.t("পাইকারি অর্ডারের চালান","Wholesale order statement")
    val notice=l.t("এটি বাণিজ্যিক বিবরণী। সংবিধিবদ্ধ ভ্যাট বা মূসক চালান নয়।","Commercial statement, not a statutory VAT invoice.")
    val detailsTitle=l.t("ইনভয়েসের পূর্ণ বিবরণ","Full statement details")
    val reviewTitle=l.t("ইনভয়েস প্রিভিউ ও শেয়ার","Statement preview and sharing")
    val previewTitle=l.t("ডাউনলোড প্রিভিউ","Download preview")
    val failureTitle=l.t("ডাউনলোড ব্যর্থ","Download failed")
    var panel by rememberSaveable(reference,supplier,tick){mutableStateOf("main")}
    var pending by rememberSaveable(reference,supplier,tick){mutableStateOf(false)}
    var writing by remember(reference,supplier,tick){mutableStateOf(false)}
    var saved by remember(reference,supplier,tick){mutableStateOf<Uri?>(null)}
    var message by remember(reference,supplier,tick){mutableStateOf<String?>(null)}
    var failure by remember(reference,supplier,tick){mutableStateOf<String?>(null)}
    var attempt by remember(reference,supplier,tick){mutableIntStateOf(0)}
    var prepared by remember(doc,l.bn,download){mutableStateOf<StatementPdfPayload?>(null)}
    val facts=remember(doc,l){doc?.let(l::facts).orEmpty()}
    fun fail(reason:String){failure=reason;message=null;saved=null;panel="failure"}
    LaunchedEffect(doc,l.bn,download,attempt){
        if(download && doc!=null){
            try{
                prepared=withContext(Dispatchers.Default){
                    val out=ByteArrayOutputStream()
                    val n=writeStatementPdf(out,heading,facts,notice)
                    StatementPdfPayload(doc,l.bn,n,out.toByteArray())
                }
            }catch(e:CancellationException){throw e}
            catch(_:Exception){fail(l.t("এই নথির পিডিএফ তৈরি করা যায়নি।","Could not prepare a PDF from this record."))}
        }
    }

    val writer=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")){uri->
        val request=vm.takeExport(reference,supplier)
        pending=false
        if(uri!=null && request!=null && SessionManager.token()==request.first){
            writing=true;message=null;saved=null
            scope.launch{
                try{
                    withContext(Dispatchers.IO){
                        require(SessionManager.token()==request.first)
                        val stream=ctx.contentResolver.openOutputStream(uri,"wt")?:error("No output stream")
                        stream.use(request.second::writeTo)
                    }
                    if(SessionManager.token()==request.first){
                        saved=uri;message=l.t("পিডিএফ সংরক্ষিত হয়েছে। পৃষ্ঠা: ","PDF saved. Pages: ")+l.qty(request.second.pages.toDouble())
                    }
                }catch(e:CancellationException){throw e}
                catch(_:Exception){fail(l.t("বাছাই করা স্থানে ফাইল লেখা যায়নি।","Could not write to the selected destination."))}
                finally{writing=false}
            }
        }else if(uri!=null){fail(l.t("নথিটি আবার খুলে পর্যালোচনা করুন।","Reopen and review this statement before saving."))}
        // User cancellation is not a successful write or an error.
    }
    fun save(){
        val pdf=prepared?:return
        if(!vm.beginExport(pdf))return
        pending=true;message=null
        val filename=pdf.document.invoiceNumber.replace(Regex("[^A-Za-z0-9._-]"),"_").take(80).ifBlank{"Zylod-statement"}
        try{writer.launch("$filename.pdf")}
        catch(_:Exception){vm.takeExport(reference,supplier);pending=false;fail(l.t("ফাইল বাছাইয়ের ব্যবস্থা নেই।","No system document picker is available."))}
    }
    fun open(page:String){
        val id=doc?.id ?: reference
        if(id.isNotBlank())openPage(page,"orderId="+Uri.encode(id)+(if(supplier||doc?.documentType=="supplier_order_statement")"&statementScope=supplier" else ""))
    }
    val actualReadFailure=download && !state.loading && doc==null && state.error!=401
    val failurePanel=actualReadFailure || panel=="failure"
    val back:(()->Unit)?=if(panel=="main"||actualReadFailure)onBack else {{panel="main"}}
    BackHandler(panel!="main" && !actualReadFailure){panel="main"}
    Scaffold(topBar={StatementHeader(title,l,back)},bottomBar={
        if(doc!=null && !failurePanel)Surface{Box(Modifier.fillMaxWidth().padding(14.dp)){
            val main=panel=="main"
            val label=when{!main->l.t("ফিরে যান","Go back");download->l.t("পিডিএফ সংরক্ষণ","Save PDF");else->l.t("ইনভয়েস ডাউনলোড","Download invoice")}
            StatementButton(label,!writing && !pending && (!main || !download || prepared!=null)){
                when{!main->panel="main";download->save();else->open("order-invoice-download")}
            }
        }}
    }){insets->
        key(panel,failurePanel){
            LazyColumn(Modifier.fillMaxSize().padding(insets),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                when{
                    failurePanel->{
                        item{Text(failureTitle,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
                        item{StatementSection{StatementFact(l.t("কারণ","Reason"),failure ?: when(state.error){
                            404->l.t("অর্ডারটি পাওয়া যায়নি।","Order not found.")
                            403->l.t("এই অ্যাকাউন্টে নথিটি উপলভ্য নয়।","This document is unavailable for this account.")
                            else->l.t("সার্ভার থেকে নথিটি পড়া যায়নি।","Could not read this document from the server.")
                        })}}
                        if(state.error!=403 && state.error!=404)item{StatementButton(l.t("আবার চেষ্টা করুন","Retry")){
                            failure=null;panel="main"
                            if(actualReadFailure)vm.load(reference,supplier)else{prepared=null;attempt++}
                        }}
                        item{InvoiceAction(l.t("ইনভয়েস দেখুন","View invoice")){open("order-invoice")}}
                        if(onBack!=null)item{InvoiceAction(l.t("ফিরে যান","Go back"),onBack)}
                    }
                    state.loading->item{CircularProgressIndicator(Modifier.size(24.dp))}
                    doc==null->item{StatementProblem(state.error?:404,l,{vm.load(reference,supplier)}){openPage("login","")}}
                    panel=="details"->{
                        item{Text(detailsTitle,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
                        items(facts.size){i->StatementFact(facts[i].first,facts[i].second)}
                        item{Text(notice)}
                    }
                    panel=="share"->{
                        item{Text(reviewTitle,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
                        item{StatementSection{
                            StatementFact(l.t("ফাইল","File"),doc.invoiceNumber+".pdf")
                            StatementFact(l.t("গোপনীয়তা","Privacy"),l.t("পিডিএফে অর্ডার, পণ্য ও আর্থিক তথ্য থাকে। প্রাপক বেছে নেওয়ার আগে নথিটি পর্যালোচনা করুন।","The PDF contains order, item and financial details. Review it before choosing a recipient."))
                        }}
                        item{InvoiceAction(l.t("ডাউনলোড পৃষ্ঠা","Download page")){open("order-invoice-download")}}
                    }
                    panel=="preview"->{
                        item{Text(previewTitle,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)}
                        item{StatementSection{
                            StatementFact(l.t("ফাইল","File"),doc.invoiceNumber+".pdf")
                            StatementFact(l.t("অর্ডার","Order"),doc.orderNumber)
                        }}
                        prepared?.let{pdf->item{StatementPdfPreview(pdf,l){fail(l.t("পিডিএফের পৃষ্ঠা দেখানো যায়নি।","Could not render the requested PDF page."))}}}
                    }
                    download->{
                        item{InvoiceBrand(l.t("চালানের ফাইল প্রস্তুত করুন","Prepare the statement file"))}
                        item{StatementSection{
                            StatementFact(l.t("ফাইলের ধরন","File format"),"PDF")
                            StatementFact(l.t("ফাইল","File"),doc.invoiceNumber+".pdf")
                            StatementFact(l.t("অর্ডার","Order"),doc.orderNumber)
                            prepared?.let{StatementFact(l.t("পৃষ্ঠা","Pages"),l.qty(it.pages.toDouble()))}
                        }}
                        item{OutlinedButton(onClick={panel="preview"},enabled=prepared!=null,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(previewTitle)}}
                        item{OutlinedButton(enabled=saved!=null && !writing,onClick={
                            saved?.let{uri->try{
                                val send=Intent(Intent.ACTION_SEND).apply{
                                    type="application/pdf";putExtra(Intent.EXTRA_STREAM,uri)
                                    clipData=ClipData.newUri(ctx.contentResolver,"PDF",uri);addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                }
                                ctx.startActivity(Intent.createChooser(send,l.t("পিডিএফ শেয়ার করুন","Share PDF")))
                            }catch(_:Exception){message=l.t("এই ডিভাইসে শেয়ার করা যাচ্ছে না।","Sharing is unavailable on this device.")}}
                        },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(l.t("শেয়ার করুন","Share"))}}
                        if(saved==null)item{Text(l.t("শেয়ার করতে আগে পিডিএফ সংরক্ষণ করুন।","Save the PDF before sharing it."),style=MaterialTheme.typography.bodySmall)}
                        message?.let{item{Text(it,Modifier.testTag("statement-export-result"))}}
                    }
                    else->{
                        item{InvoiceBrand(heading)}
                        item{StatementSection{
                            StatementFact(l.t("ইনভয়েস","Statement"),doc.invoiceNumber)
                            StatementFact(l.t("অর্ডার","Order"),doc.orderNumber)
                        }}
                        items(doc.items.size){i->val line=doc.items[i];StatementFact(line.originalItem?.productName?:line.productName?:line.name?:l.t("অর্ডার লাইন","Order line"),l.money(line.total))}
                        item{StatementSection{
                            StatementFact(l.t("অন্তর্ভুক্ত পরিবহন খরচ","Included freight"),l.money(doc.freightEvidence?.includedAmount?:doc.shipping))
                            if((doc.freightEvidence?.separateShipments?:0)>0)StatementFact(l.t("আলাদা পরিবহন, মোটে নেই","Separate freight, excluded"),l.qty(doc.freightEvidence?.separateShipments?.toDouble())+l.t(" চালান"," shipment(s)"))
                            StatementFact(l.t("নথিভুক্ত মোট","Recorded total"),l.money(doc.grandTotal))
                        }}
                        item{InvoiceAction(detailsTitle){panel="details"}}
                        item{InvoiceAction(reviewTitle){panel="share"}}
                        item{Text(notice,style=MaterialTheme.typography.bodySmall)}
                    }
                }
            }
        }
    }
}

@Composable private fun InvoiceAction(label:String,action:()->Unit){
    OutlinedButton(onClick=action,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(label)}
}
@Composable private fun InvoiceBrand(subtitle:String){
    StatementSection{
        Column(Modifier.fillMaxWidth().padding(14.dp),horizontalAlignment=Alignment.CenterHorizontally){
            ZylodMark(Modifier.size(40.dp))
            Text("Zylod",style=MaterialTheme.typography.titleLarge,color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Black)
            Text(subtitle,style=MaterialTheme.typography.bodyMedium)
        }
    }
}
