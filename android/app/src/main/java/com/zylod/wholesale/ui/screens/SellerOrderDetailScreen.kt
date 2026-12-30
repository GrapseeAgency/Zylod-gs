package com.zylod.wholesale.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.logistics.orderIdFromQuery
import com.zylod.wholesale.ui.nav.RouteOwnership.queryParam
import com.zylod.wholesale.ui.orderdetail.recordedMoney
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.sellerops.sellerArchiveOwner
import com.zylod.wholesale.ui.suppliercore.pickingFacts
import com.zylod.wholesale.ui.suppliercore.shipmentsFor
import kotlinx.coroutines.CancellationException

data object SellerOrderDetailPageMeta : NativePageMeta() {
    override val pageId="seller-order-detail"
    override val title="Shipment packing details"
    override val category="Orders & Logistics"
    override val kind=NativePageKind.ORDERS
    override val endpoint:String?=null
    override val summary="Recorded picking information for the supplier's selected order and shipment."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("supplier-orders","Supplier orders"))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun SellerOrderDetailScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String) {
    val ctx=LocalContext.current.applicationContext
    val id=orderIdFromQuery(query)
    val sid=queryParam(query,"subOrderId").takeIf(String::isNotBlank)
    val owner=sellerArchiveOwner()
    var retry by remember(id,sid,owner){mutableIntStateOf(0)}
    var loading by remember(id,sid,owner){mutableStateOf(false)}
    var failure by remember(id,sid,owner){mutableStateOf<String?>(null)}
    var record by remember(id,sid,owner){mutableStateOf<SellerPickOrder?>(null)}
    LaunchedEffect(id,sid,retry,owner) {
        record=null;failure=null
        if(id==null || owner==null) return@LaunchedEffect
        loading=true
        try {
            val base=ServerConfig.resolve(ctx)
            val response=ApiClient.supplierCoreApi(base).pickOrder(id)
            val actual=response.body()?.takeIf {response.isSuccessful && it.success}?.data
            if(sellerArchiveOwner()!=owner || ServerConfig.cached(ctx)?.trimEnd('/')!=base.trimEnd('/')) {
                failure="The signed-in account or source changed. Reopen this shipment."
            } else if(actual?.shipmentsFor(id,sid)==null) {
                failure=if(response.code() in setOf(401,403,404) || response.isSuccessful) "This shipment is not available to the current account."
                    else "Could not verify this shipment. Retry when connected."
            } else record=actual
        } catch(c:CancellationException){throw c} catch(_:Exception){failure="Could not verify this shipment. Retry when connected."}
        finally {loading=false}
    }
    Scaffold(topBar={TopAppBar(title={Text("Shipment packing details")},navigationIcon={
        if(onBack!=null) IconButton(onClick=onBack){ Icon(Icons.AutoMirrored.Outlined.ArrowBack,"Back") }
    })}){inset ->
        LazyColumn(Modifier.fillMaxSize().padding(inset).testTag("seller-picking-scroll"),
            contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            if(id==null) item {OutlinedButton(onClick={openPage("supplier-orders","")}){Text("Choose a shipment")}}
            else if(owner==null) item {OutlinedButton(onClick={openPage("login","")}){Text("Sign in to view your shipments")}}
            else if(loading) item {LinearProgressIndicator(Modifier.fillMaxWidth())}
            else if(failure!=null) item {Column{Text(failure.orEmpty()); TextButton(onClick={retry++}){Text("Retry")}}}
            else record?.let {order ->
                item{Text(order.orderNumber?:"Recorded order",fontWeight=FontWeight.Bold)
                    Text("Order payment status: "+(order.paymentStatus?:"Not recorded"))}
                order.shipmentsFor(id,sid).orEmpty().forEach {ship ->
                    item(key="heading-"+ship.id){Column{Text("Shipment: "+ship.id,modifier=Modifier.testTag("seller-picking-shipment-"+ship.id))
                        Text("Status: "+(ship.status?:"Not recorded")+" · Goods: "+recordedMoney(ship.subtotal))}}
                    items(ship.items,key={ship.id+":"+it.id}) {line ->
                        OutlinedCard(Modifier.fillMaxWidth().testTag("seller-pick-line-"+line.id)) {
                            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(3.dp)){
                                pickingFacts(line.pickingIdentity,line.product?.name,line.purchaseBasis,line.quantity,line.totalPrice).forEachIndexed { index,fact ->
                                    Text(fact,fontWeight=if(index==0) FontWeight.Bold else FontWeight.Normal)
                                }
                                Text("Recorded unit price: "+recordedMoney(line.unitPrice))
                            }
                        }
                    }
                }
            }
        }
    }
}
