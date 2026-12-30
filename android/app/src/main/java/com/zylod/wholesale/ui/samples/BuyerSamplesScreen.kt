package com.zylod.wholesale.ui.samples

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.BuyerSampleRecord
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.nav.RouteOwnership.queryParam

@OptIn(ExperimentalMaterial3Api::class,ExperimentalComposeUiApi::class)
@Composable
fun BuyerSamplesScreen(onBack:(()->Unit)?,query:String,openPage:(String,String)->Unit) {
    val app=LocalContext.current.applicationContext
    val vm:BuyerSamplesViewModel=viewModel(key="buyer-samples:"+query) {BuyerSamplesViewModel(app)}
    val st by vm.state.collectAsStateWithLifecycle()
    var review by remember(query) {mutableStateOf<BuyerSampleRecord?>(null)}
    LaunchedEffect(query){vm.open(queryParam(query,"sampleId"),queryParam(query,"productId"))}
    Scaffold(topBar={TopAppBar(title={Text(if(st.exact!=null) "Sample request" else "My samples")},navigationIcon={
        onBack?.let {IconButton(onClick=it){Icon(Icons.AutoMirrored.Outlined.ArrowBack,"Go back")}}
    })}) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding).testTag("buyer-samples-scroll"),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            val draftId=queryParam(query,"requestProductId").takeIf(String::isNotBlank)
            val optionId=queryParam(query,"optionId").takeIf(String::isNotBlank)
            if(st.exact==null) item {SampleFilingPanel(draftId,optionId){id->openPage("my-samples","sampleId="+android.net.Uri.encode(id))}}
            item {
                Text("Supplier-coordinated samples",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                Text("A sample request is not a bulk order, payment or stock reservation.")
                if(st.exact==null) Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                    listOf(null,"requested","shipped","delivered","cancelled").forEach {status->
                        FilterChip(selected=st.status==status,onClick={vm.filter(status)},enabled=!st.busy,label={Text(status?.replaceFirstChar {it.uppercase()} ?: "All")})
                    }
                }
            }
            st.report?.let {item {Text(it,Modifier.testTag("sample-action-result"),color=MaterialTheme.colorScheme.primary)}}
            st.error?.let {item {Text(it,color=MaterialTheme.colorScheme.error)}}
            if(st.error!=null && com.zylod.wholesale.data.session.SessionManager.token().isNullOrBlank()) item {
                OutlinedButton(onClick={openPage("login","")}){Text("Sign in as buyer")}
            }
            if(st.loading) item {LinearProgressIndicator(Modifier.fillMaxWidth())}
            if(!st.loading && st.error==null && st.rows.isEmpty()) item {Text(if(st.exact!=null) "No matching request in your buyer account." else "No sample requests in this view.")}
            if(st.rows.isNotEmpty() && st.exact==null) item {Text("Showing "+st.rows.size+(st.total?.let {" of "+it}.orEmpty()))}
            items(st.rows,key={it.id}) {row ->
                OutlinedCard(Modifier.fillMaxWidth().testTag("buyer-sample-"+row.id)) {Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(5.dp)) {
                    Text(row.titleLabel(),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
                    Text("Request: "+row.id)
                    Text("Status: "+(row.status ?: "Not reported"))
                    row.sampleFacts().forEach {Text(it)}
                    row.allowedAction()?.let {action ->
                        OutlinedButton(onClick={review=row},enabled=!st.busy && !st.loading,modifier=Modifier.testTag("review-sample-"+row.id)) {
                            Text(if(action=="cancel") "Cancel request" else "Confirm sample received")
                        }
                    }
                }}
            }
            if(st.next!=null) item {OutlinedButton(onClick={vm.load(more=true)},enabled=!st.loading && !st.busy){Text("Load more requests")}}
            item {TextButton(onClick={vm.load()},enabled=!st.loading && !st.busy){Text("Refresh")}}
        }
    }
    review?.let {row ->
        val deliver=row.allowedAction()=="deliver"
        AlertDialog(onDismissRequest={review=null},
                        modifier=Modifier.semantics { testTagsAsResourceId=true },
            title={Text(if(deliver) "Did you receive this sample?" else "Cancel this sample request?")},
            text={Column { Text(row.titleLabel());Text(row.sampleFacts().first());Text("Request: "+row.id);Text(if(deliver) "Confirm only if this exact sample has arrived. This does not record a payment." else "The supplier will see this request as cancelled.") }},
            confirmButton={TextButton(onClick={review=null;vm.confirm(row)},modifier=Modifier.testTag("sample-confirm-action")){Text(if(deliver) "Confirm receipt" else "Cancel request")}},
            dismissButton={TextButton(onClick={review=null},modifier=Modifier.testTag("sample-keep")){Text("Keep unchanged")}})
    }
}
