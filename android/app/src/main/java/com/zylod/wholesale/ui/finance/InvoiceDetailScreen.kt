package com.zylod.wholesale.ui.finance

import android.content.ClipData
import android.content.Intent
import android.net.Uri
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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable fun InvoiceDetailScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val ctx=LocalContext.current;val scope=rememberCoroutineScope()
    val reference=remember(query){RouteQueryHelper.queryParam(query,"orderId").ifBlank{RouteQueryHelper.queryParam(query,"id")}}
    val supplier=remember(query){RouteQueryHelper.queryParam(query,"statementScope")=="supplier"}
    val vm:InvoiceDetailViewModel=viewModel(key="commercial-document-$pageId"){InvoiceDetailViewModel(ctx.applicationContext)}
    val state by vm.state.collectAsStateWithLifecycle();val tick by SessionManager.expiredTick.collectAsStateWithLifecycle()
    val l=statementLabels();val download=pageId=="order-invoice-download"
    LaunchedEffect(reference,supplier,tick){vm.load(reference,supplier)}
    val doc=state.record?.takeIf{vm.isCurrent(it) && it.matches(reference,supplier)}
    val title=if(download)l.t("ইনভয়েস ডাউনলোড","Invoice download") else l.t("অর্ডারের ইনভয়েস","Order statement")
    val heading=l.t("পাইকারি অর্ডারের চালান","Wholesale order statement")
    val notice=l.t("এটি বাণিজ্যিক বিবরণী। সংবিধিবদ্ধ ভ্যাট বা মূসক চালান নয়।","Commercial statement, not a statutory VAT invoice.")
    var pending by rememberSaveable(reference,supplier,tick){mutableStateOf(false)}
    var writing by remember(reference,supplier,tick){mutableStateOf(false)}
    var saved by remember(reference,supplier,tick){mutableStateOf<Uri?>(null)}
    var message by remember(reference,supplier,tick){mutableStateOf<String?>(null)}
    val writer=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")){uri->
        val request=vm.takeExport(reference,supplier);pending=false
        if(uri!=null && request!=null && SessionManager.token()==request.first){
            writing=true;message=null
            scope.launch{
                try{
                    val count=withContext(Dispatchers.IO){
                        require(SessionManager.token()==request.first)
                        val stream=ctx.contentResolver.openOutputStream(uri,"wt")?:error("No output stream")
                        stream.use{writeStatementPdf(it,heading,l.facts(request.second),notice)}
                    }
                    if(SessionManager.token()==request.first){saved=uri;message=l.t("পিডিএফ সংরক্ষিত হয়েছে। পৃষ্ঠা: ","PDF saved. Pages: ")+l.qty(count.toDouble())}
                }catch(e:kotlinx.coroutines.CancellationException){throw e}catch(_:Exception){message=l.t("পিডিএফ সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।","Could not save the PDF. Try again.")}
                finally{writing=false}
            }
        }else if(uri!=null){message=l.t("নথিটি আবার খুলে সংরক্ষণ করুন।","Reopen the statement before saving.")}
    }
    val facts=remember(doc,l){doc?.let(l::facts).orEmpty()}
    fun save(d:CommercialDocument){
        if(!vm.beginExport(d))return
        pending=true;message=null
        val safe=d.invoiceNumber.replace(Regex("[^A-Za-z0-9._-]"),"_").take(80).ifBlank{"Zylod-statement"}
        try{writer.launch("$safe.pdf")}catch(_:Exception){vm.takeExport(reference,supplier);pending=false;message=l.t("ফাইল বাছাইয়ের ব্যবস্থা নেই।","No document picker is available.")}
    }
    Scaffold(topBar={StatementHeader(title,l,onBack)},bottomBar={
        if(doc!=null)Surface{Box(Modifier.fillMaxWidth().padding(14.dp)){
            StatementButton(if(download)l.t("পিডিএফ সংরক্ষণ","Save PDF")else l.t("ইনভয়েস ডাউনলোড","Download invoice"),!writing&&!pending){
                if(download)save(doc)else openPage("order-invoice-download","orderId="+Uri.encode(doc.id)+(if(supplier)"&statementScope=supplier" else ""))
            }
        }}
    }){insets->
        LazyColumn(Modifier.fillMaxSize().padding(insets),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            when{
                state.loading->item{CircularProgressIndicator(Modifier.size(24.dp))}
                doc==null->item{StatementProblem(state.error?:404,l,{vm.load(reference,supplier)}){openPage("login","")}}
                else->{
                    item{
                        StatementSection{
                            Column(Modifier.fillMaxWidth().padding(14.dp),horizontalAlignment=Alignment.CenterHorizontally){
                                ZylodMark(Modifier.size(40.dp))
                                Text("Zylod",style=MaterialTheme.typography.titleLarge,color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Black)
                                Text(if(download)l.t("চালানের ফাইল প্রস্তুত করুন","Prepare the statement file")else heading,style=MaterialTheme.typography.bodyMedium)
                            }
                        }
                    }
                    if(download){
                        item{StatementSection{
                            StatementFact(l.t("ফাইলের ধরন","File format"),"PDF")
                            StatementFact(l.t("ইনভয়েস","Statement"),doc.invoiceNumber)
                            StatementFact(l.t("অর্ডার","Order"),doc.orderNumber)
                        }}
                        item{
                            OutlinedButton(enabled=saved!=null && !writing,onClick={
                                saved?.let{uri->try{
                                    val send=Intent(Intent.ACTION_SEND).apply{type="application/pdf";putExtra(Intent.EXTRA_STREAM,uri);clipData=ClipData.newUri(ctx.contentResolver,"PDF",uri);addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)}
                                    ctx.startActivity(Intent.createChooser(send,l.t("পিডিএফ শেয়ার করুন","Share PDF")))
                                }catch(_:Exception){message=l.t("এই ডিভাইসে শেয়ার করা যাচ্ছে না।","Sharing is unavailable on this device.")}}
                            },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(l.t("শেয়ার করুন","Share"))}
                            if(saved==null)Text(l.t("শেয়ার করতে আগে পিডিএফ সংরক্ষণ করুন।","Save the PDF before sharing it."),style=MaterialTheme.typography.bodySmall)
                        }
                    } else{
                        items(facts.size){i->Surface(shape=androidx.compose.foundation.shape.RoundedCornerShape(8.dp),modifier=Modifier.testTag("statement-fact")){StatementFact(facts[i].first,facts[i].second)}}
                    }
                    item{Text(notice,style=MaterialTheme.typography.bodySmall)}
                    message?.let{item{Text(it,Modifier.testTag("statement-export-result"))}}
                }
            }
        }
    }
}
