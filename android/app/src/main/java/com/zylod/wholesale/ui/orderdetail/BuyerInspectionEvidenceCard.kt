package com.zylod.wholesale.ui.orderdetail

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.CancellationException

/** The authenticated endpoint scopes actual inspections to this buyer AND order.
 * Loading and opening a report are separate decisions; no remote report is fetched here. */
@Composable
internal fun BuyerInspectionEvidenceCard(orderId:String,exactId:String?) {
    val app=LocalContext.current.applicationContext
    val uriHandler=androidx.compose.ui.platform.LocalUriHandler.current
    val owner=parseBuyerId(SessionManager.userJson())
    val token=SessionManager.token()
    val origin=ServerConfig.cached(app)?.trimEnd('/')
    var expanded by remember(owner,token,origin,orderId,exactId){mutableStateOf(exactId!=null)}
    var rows by remember(owner,token,origin,orderId,exactId){mutableStateOf(emptyList<BuyerInspectionRow>())}
    var next by remember(owner,token,origin,orderId,exactId){mutableStateOf<String?>(null)}
    var cursor by remember(owner,token,origin,orderId,exactId){mutableStateOf<String?>(null)}
    var prior by remember(owner,token,origin,orderId,exactId){mutableStateOf(emptyList<String?>())}
    var refresh by remember(owner,token,origin,orderId,exactId){mutableIntStateOf(0)}
    var loading by remember(owner,token,origin,orderId,exactId){mutableStateOf(false)}
    var error by remember(owner,token,origin,orderId,exactId){mutableStateOf<String?>(null)}
    LaunchedEffect(expanded,owner,token,origin,orderId,exactId,cursor,refresh) {
        if(!expanded)return@LaunchedEffect
        error=null;loading=true
        rows=emptyList();next=null
        try {
            val base=ServerConfig.resolve(app);val id=exactId
            val buyer=SessionManager.userJson()?.let {runCatching {ApiClient.json.decodeFromString(UserProfileSeed.serializer(),it).userType}.getOrNull()}=="buyer"
            if(!buyer || owner.isNullOrBlank() || token.isNullOrBlank()) error="Sign in with the buyer account that owns this order."
            else {
                val api=ApiClient.retrofit(base).create(BuyerInspectionEvidenceApi::class.java)
                val response=api.list(orderId,id,if(id==null) 20 else 1,cursor)
                check(SessionManager.token()==token && parseBuyerId(SessionManager.userJson())==owner && ServerConfig.cached(app)?.trimEnd('/')==base.trimEnd('/'))
                val body=response.body()?.takeIf {response.isSuccessful && it.success} ?: kotlin.error("Inspection history unavailable")
                val loaded=body.data?.inspections ?: kotlin.error("Missing inspection records")
                check(loaded.all {it.orderId==orderId && it.id.isNotBlank() && (id==null || it.id==id)} && (id==null || loaded.size<=1))
                if(body.pagination?.hasMore==true) check(!body.pagination.nextCursor.isNullOrBlank() && body.pagination.nextCursor!=cursor)
                rows=loaded.distinctBy {it.id}
                next=body.pagination?.takeIf {it.hasMore}?.nextCursor
            }
        } catch(c:CancellationException){
            throw c
        } catch(_:Exception){
            error="Could not verify inspection records for this order. Refresh to retry."
        } finally {
            loading=false
        }
    }
    OutlinedCard(Modifier.fillMaxWidth().testTag("order-inspection-evidence")) {Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(7.dp)){
        Text("Order inspections",fontWeight=FontWeight.Bold)
        if(!expanded) OutlinedButton(onClick={expanded=true}){Text("View inspection history")}
        else {
            if(loading) LinearProgressIndicator(Modifier.fillMaxWidth())
            error?.let {Text(it,color=MaterialTheme.colorScheme.error)}
            if(!loading && error==null && rows.isEmpty()) Text(if(exactId==null) "No recorded inspections for this order." else "No matching inspection in this order.")
            rows.forEach {row ->
                HorizontalDivider()
                Column(Modifier.testTag("inspection-record-"+row.id)) {
                    row.facts().forEach {Text(it)}
                    row.safeReport()?.let {url->
                        SelectionContainer {Text(url,modifier=Modifier.testTag("inspection-report-location"))}
                        TextButton(onClick={runCatching {uriHandler.openUri(url)}.onFailure {error="No app could open the recorded report location."}}){Text("Open recorded report externally")}
                    }
                }
            }
            if(exactId==null && (next!=null || prior.isNotEmpty())) {
                Text("Inspection page "+(prior.size+1))
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick={cursor=prior.last();prior=prior.dropLast(1)},enabled=!loading && prior.isNotEmpty()){Text("Previous")}
                    OutlinedButton(onClick={prior=prior+cursor;cursor=next},enabled=!loading && next!=null){Text("Next")}
                }
            }
            TextButton(onClick={prior=emptyList();cursor=null;refresh++},enabled=!loading){Text("Refresh inspections")}
        }
    }}
}
