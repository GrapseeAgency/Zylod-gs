package com.zylod.wholesale.ui.orders

import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.selection.selectable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Inventory
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import com.zylod.wholesale.util.breakableOrderToken
import com.zylod.wholesale.data.api.exactQuantityText
import kotlinx.coroutines.delay

@Composable private fun orderStatusText(status:String?):String=when(status){
    "all"->zText("সকল","All")
    "pending"->zText("অপেক্ষমাণ","Pending")
    "processing"->zText("প্রক্রিয়াধীন","Processing")
    "confirmed"->zText("নিশ্চিত","Confirmed")
    "packed"->zText("প্যাক করা হয়েছে","Packed")
    "shipped"->zText("পাঠানো হয়েছে","Shipped")
    "partial"->zText("আংশিক অগ্রগতি","Partially fulfilled")
    "delivered"->zText("পৌঁছেছে","Delivered")
    "cancelled"->zText("বাতিল","Cancelled")
    "returned"->zText("ফেরত","Returned")
    else->zText("অবস্থা অজানা","Status unknown")
}
@Composable private fun paymentStateText(status:String?):String=when(status){
    "paid"->zText("পরিশোধিত","Paid")
    "unpaid"->zText("অপরিশোধিত","Unpaid")
    "pending"->zText("পেমেন্ট অপেক্ষমাণ","Payment pending")
    "partially_paid","partial"->zText("আংশিক পরিশোধিত","Partially paid")
    "refunded"->zText("রিফান্ড হয়েছে","Refunded")
    "partially_refunded"->zText("আংশিক রিফান্ড","Partially refunded")
    "failed"->zText("ব্যর্থ","Failed")
    else->zText("পেমেন্টের অবস্থা অজানা","Payment state unknown")
}
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun OrdersScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,openAuth:()->Unit){
    val context=LocalContext.current
    val vm:OrdersViewModel=viewModel{OrdersViewModel(context.applicationContext)}
    val s by vm.state.collectAsStateWithLifecycle()
    var filterOpen by rememberSaveable{mutableStateOf(false)}
    var draftStatus by rememberSaveable{mutableStateOf("all")}
    var draftSearch by rememberSaveable{mutableStateOf("")}
    LaunchedEffect(Unit){vm.enter();while(true){vm.checkOwner();delay(500)}}
    if(filterOpen)AlertDialog(onDismissRequest={filterOpen=false},title={Text(zText("অর্ডার ফিল্টার","Order filters"))},text={
        LazyColumn(Modifier.heightIn(max=360.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            item{OutlinedTextField(draftSearch,{draftSearch=it},label={Text(zText("অর্ডার নম্বর বা সরবরাহকারী","Order number or supplier"))},singleLine=true,modifier=Modifier.fillMaxWidth())}
            items(buyerOrderStatuses.toList()){status->Row(Modifier.fillMaxWidth().heightIn(min=48.dp).selectable(draftStatus==status,role=Role.RadioButton,onClick={draftStatus=status}),verticalAlignment=Alignment.CenterVertically){RadioButton(draftStatus==status,null);Text(orderStatusText(status))}}
        }
    },confirmButton={TextButton({vm.filter(draftStatus,draftSearch);filterOpen=false}){Text(zText("ফিল্টার প্রয়োগ করুন","Apply filters"))}},dismissButton={TextButton({filterOpen=false}){Text(zText("বাতিল","Cancel"))}})
    Scaffold(topBar={TopAppBar(title={Text(zText("আমার অর্ডার","My Orders"),fontSize=18.sp,fontWeight=FontWeight.Bold)},navigationIcon={
        if(onBack!=null)IconButton(onClick=onBack){Icon(Icons.AutoMirrored.Outlined.ArrowBack,zText("ফিরে যান","Back"))}
    },actions={if(!s.needsAuth)TextButton(vm::refresh,enabled=!s.loading){Text(zText("রিফ্রেশ","Refresh"))}})}){padding->
        if(s.needsAuth){
            Column(Modifier.fillMaxSize().padding(padding).padding(24.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
                Icon(Icons.Outlined.Inventory,null,Modifier.size(48.dp))
                Text(zText("নিজের অর্ডার দেখতে লগইন করুন","Sign in to view your orders"),fontSize=18.sp,fontWeight=FontWeight.Bold)
                Button(openAuth,Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("লগইন করুন","Sign in"))}
                OutlinedButton({openPage("all-products","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পণ্য দেখুন","Browse products"))}
            }
        }else{
            val scroll=key(s.status,s.search){rememberLazyListState()}
            LazyColumn(Modifier.fillMaxSize().padding(padding).testTag("design-059-orders"),state=scroll,contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                item{
                    OutlinedButton({draftStatus=s.status;draftSearch=s.search;filterOpen=true},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("অর্ডার ফিল্টার: ","Filter orders: ")+orderStatusText(s.status))}
                    if(s.search.isNotBlank())Text(zText("অনুসন্ধান: ","Search: ")+s.search)
                    if(s.initialized&&!s.loading)Text(LocalZylodLanguage.current.digits(s.total.toString())+zText("টি অর্ডার"," orders"))
                }
                if(s.loading&&s.orders.isEmpty())item{CircularProgressIndicator()}
                if(s.error)item{
                    Text(if(s.staleCursor)zText("অর্ডারের তালিকা বদলেছে। নতুন করে লোড করুন।","Order history changed. Reload the list.")else zText("অর্ডার লোড হয়নি।","Orders could not be loaded."))
                    TextButton(vm::retry){Text(zText("আবার চেষ্টা","Retry"))}
                }
                if(s.initialized&&!s.loading&&!s.error&&s.orders.isEmpty())item{
                    Column(Modifier.fillMaxWidth().padding(20.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(12.dp)){
                        Icon(Icons.Outlined.Inventory,null,Modifier.size(48.dp))
                        Text(if(s.status=="all"&&s.search.isBlank())zText("এখনও অর্ডার নেই","No orders yet")else zText("এই ফিল্টারে অর্ডার নেই","No matching orders"),fontWeight=FontWeight.Bold,fontSize=18.sp)
                        if(s.status!="all"||s.search.isNotBlank())OutlinedButton({vm.filter("all","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("ফিল্টার মুছুন","Clear filters"))}
                        else Button({openPage("all-products","")},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("পণ্য দেখুন","Browse products"))}
                    }
                }
                items(s.orders,key={it.id}){order->BuyerOrderCard(order,openPage)}
                if(s.nextCursor!=null)item{
                    OutlinedButton(vm::more,enabled=!s.loading&&!s.staleCursor,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(s.loading)zText("লোড হচ্ছে…","Loading…")else zText("আরও অর্ডার","More orders"))}
                }
            }
        }
    }
}
@Composable private fun BuyerOrderCard(row:BuyerOrderRecord,openPage:(String,String)->Unit){
    val lang=LocalZylodLanguage.current
    val query="orderId="+Uri.encode(row.id)
    Surface(shape=RoundedCornerShape(16.dp),color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth().testTag("buyer-order-"+row.id)){
        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(row.number?.takeIf(String::isNotBlank)?.let{breakableOrderToken(it)}?:zText("অর্ডার নম্বর পাওয়া যায়নি","Order number unavailable"),fontSize=16.sp,fontWeight=FontWeight.Bold)
            row.placedAt?.takeIf(String::isNotBlank)?.let{Text(lang.digits(it.take(10)))}
            Text(zText("শিপমেন্ট: ","Shipment: ")+orderStatusText(row.status),fontWeight=FontWeight.SemiBold)
            Text(zText("পেমেন্ট: ","Payment: ")+paymentStateText(row.payment),fontWeight=FontWeight.SemiBold)
            Text(zText("রেকর্ডকৃত মোট: ","Recorded total: ")+(row.total?.takeIf{it.isFinite()}?.let{lang.digits("৳"+exactQuantityText(it))}?:zText("তথ্য নেই","Unavailable")),fontWeight=FontWeight.Bold)
            val names=row.shipments.mapNotNull{it.supplier?.name?.takeIf(String::isNotBlank)}.distinct()
            if(names.isNotEmpty())Text(names.joinToString(" · "))
            Text(lang.digits(row.shipments.size.toString())+zText("টি সরবরাহকারী শিপমেন্ট"," supplier shipments"))
            Button({openPage("order-detail",query)},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("অর্ডারের বিস্তারিত","Order details"))}
            OutlinedButton({openPage("track-order",query)},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("অর্ডার ট্র্যাক","Track order"))}
            TextButton({openPage("order-receipt",query)},Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("অর্ডার রসিদ","Order receipt"))}
        }
    }
}
