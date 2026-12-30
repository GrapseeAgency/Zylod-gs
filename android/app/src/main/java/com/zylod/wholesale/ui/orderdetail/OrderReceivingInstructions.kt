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
import androidx.compose.ui.unit.sp
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.OrderDetailOrder
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/** Only an explicit tap requests one receiving rail. These values are not persisted or logged. */
@Composable
internal fun OrderReceivingInstructions(order:OrderDetailOrder) {
    val app=LocalContext.current.applicationContext
    val owner=parseBuyerId(SessionManager.userJson());val token=SessionManager.token()
    val origin=ServerConfig.cached(app)?.trimEnd('/')
    if(owner==null || owner!=order.buyerId || token==null || origin==null || order.proofBalance()==null) return
    key(order.id,owner,token,origin){
        val scope=rememberCoroutineScope()
        var expanded by remember {mutableStateOf(false)}
        var rail by remember {mutableStateOf<ReceivingMethod?>(null)}
        var result by remember {mutableStateOf<ReceivingView?>(null)}
        var job by remember {mutableStateOf<Job?>(null)}
        var sequence by remember {mutableLongStateOf(0L)}
        fun reset(){sequence++;job?.cancel();rail=null;result=null}
        OutlinedButton(onClick = { reset(); expanded = !expanded },modifier=Modifier.fillMaxWidth().testTag("receiving-toggle")){
            Text(if(expanded) "Hide receiving details" else "View official receiving details")
        }
        if(expanded) Column(Modifier.fillMaxWidth().padding(vertical=4.dp).testTag("receiving-methods"),verticalArrangement=Arrangement.spacedBy(5.dp)){
            Text("Choose a method to view its configured receiving account for this order. Viewing details does not send money or record a payment.",fontSize=12.sp)
            ReceivingMethod.entries.forEach { selected ->
                OutlinedButton(onClick={
                    reset();rail=selected;val request=sequence
                    job=scope.launch {
                        fun same()=SessionManager.token()==token && parseBuyerId(SessionManager.userJson())==owner && ServerConfig.cached(app)?.trimEnd('/')==origin
                        if(!same()){if(sequence==request)result=ReceivingView(error="Account changed. Reopen the order.");return@launch}
                        val found=readReceivingAccount(ApiClient.orderDetailApi(origin),order,selected)
                        if(sequence==request)result=if(same()) found else ReceivingView(error="Account changed. Reopen the order.")
                    }
                },modifier=Modifier.fillMaxWidth().testTag("receiving-select-"+selected.name)){Text(selected.title)}
            }
            val current=result
            if(rail!=null && current==null) Text("Loading selected method…",fontSize=12.sp)
            current?.error?.let { Text(it,modifier=Modifier.testTag("receiving-error"),color=MaterialTheme.colorScheme.error,fontSize=12.sp) }
            current?.item?.let { row ->
                SelectionContainer {
                    Column(Modifier.fillMaxWidth().testTag("receiving-exact"),verticalArrangement=Arrangement.spacedBy(3.dp)) {
                        Text(rail?.title.orEmpty(),fontWeight=FontWeight.Bold)
                        row.bankName?.let {Text("Bank: "+it)}
                        Text("Receiving account: "+row.receivingAccount)
                        Text("Order reference: "+row.reference)
                    }
                }
            }
        }
    }
}
