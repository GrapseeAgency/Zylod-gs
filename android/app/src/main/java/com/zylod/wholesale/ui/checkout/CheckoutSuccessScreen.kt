package com.zylod.wholesale.ui.checkout

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.ui.finance.*

private enum class ConfirmPanel{Order,Payment,Receipt,Delivery}
@Composable fun CheckoutSuccessScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
 val ctx=LocalContext.current.applicationContext;val l=statementLabels();val t=l::t;val id=confirmationId(query)
 val vm:CheckoutSuccessViewModel=viewModel(key="native-buyer-confirmation:"+pageId){CheckoutSuccessViewModel(ctx)}
 val state by vm.state.collectAsStateWithLifecycle()
 val originalPanel=if(pageId=="payment-pending")ConfirmPanel.Payment else ConfirmPanel.Order
 var panel by rememberSaveable(id,pageId){mutableStateOf(originalPanel)}
 DisposableEffect(vm,id){
    val cfg=ctx.getSharedPreferences(FinanceCacheKeys.PREFS,Context.MODE_PRIVATE);val sec=ZylodApp.instance.securePrefs
    val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,k->if(k=="auth_token"||k=="native_base_url"){panel=originalPanel;vm.load(id)}}
    cfg.registerOnSharedPreferenceChangeListener(listener);sec.registerOnSharedPreferenceChangeListener(listener);vm.load(id)
    onDispose{cfg.unregisterOnSharedPreferenceChangeListener(listener);sec.unregisterOnSharedPreferenceChangeListener(listener)}
 }
 val order=state.order?.takeIf{vm.current(it,id)};val evidence=order?.evidence()
 fun open(route:String){if(order!=null&&vm.current(order,id))openPage(route,"orderId="+Uri.encode(order.id))}
 val back:()->Unit={if(panel!=originalPanel)panel=originalPanel else onBack?.invoke()}
 BackHandler(panel!=originalPanel){back()}
 val title=t("অর্ডার নিশ্চিত","Order confirmation");val payment=t("পেমেন্টের অবস্থা","Payment status");val receipt=t("অর্ডারের রসিদ","Order receipt");val delivery=t("ডেলিভারি","Delivery")
 val missing=t("নথিভুক্ত নেই","Not recorded")
 val money=when(evidence?.kind){
    ConfirmationMoney.COD_UNPAID->t("ক্যাশ অন ডেলিভারি · অপরিশোধিত","Cash on delivery · unpaid")
    ConfirmationMoney.MANUAL_PENDING->t("ম্যানুয়াল পেমেন্ট · যাচাই অপেক্ষমাণ","Manual payment · awaiting verification")
    ConfirmationMoney.UNPAID->t("অপরিশোধিত","Unpaid")
    ConfirmationMoney.PAID->t("পরিশোধিত","Paid")
    ConfirmationMoney.PARTIAL->t("আংশিক পেমেন্ট নথিভুক্ত","Partial payment recorded")
    ConfirmationMoney.REFUND_RECORDED->t("ফেরতের অবস্থা নথিভুক্ত","Refund status recorded")
    else->t("পরিশোধ নিশ্চিত করা যায়নি","Payment not confirmed")
 }
 val actions:List<Pair<String,()->Unit>> = if(order!=null&&panel==ConfirmPanel.Order)listOf(payment to {panel=ConfirmPanel.Payment},receipt to {panel=ConfirmPanel.Receipt},delivery to {panel=ConfirmPanel.Delivery})else emptyList()
 Scaffold(containerColor=Color(0xfffbfaf9),contentColor=Color(0xff211911),topBar={StatementHeader(when(panel){
    ConfirmPanel.Order->title;ConfirmPanel.Payment->payment;ConfirmPanel.Receipt->receipt;ConfirmPanel.Delivery->delivery},l,back,actions=actions)
 },bottomBar={if(order!=null){Surface(color=Color(0xfffffdfb)){Column{HorizontalDivider();Button(
    onClick={if(panel==ConfirmPanel.Receipt)open("order-invoice")else open("order-detail")},
    modifier=Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=14.dp,vertical=9.dp).heightIn(min=48.dp).testTag("confirmation-open-order"),
    colors=ButtonDefaults.buttonColors(containerColor=Color(0xffc90019)),shape=RoundedCornerShape(13.dp)){
        Text(if(panel==ConfirmPanel.Receipt)t("ইনভয়েস দেখুন","View invoice")else t("অর্ডার দেখুন","View order"))
    }}}}}){pad->
    key(panel,id){Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(15.dp).testTag("order-confirmation"),
       verticalArrangement=Arrangement.spacedBy(11.dp)){
       when{
          id==null->{StatementNotice(t("কোনো অর্ডার বেছে নেওয়া হয়নি।","No order selected."));StatementButton(t("আমার অর্ডার","My orders")){openPage("buyer-orders","")}}
          state.loading->LinearProgressIndicator(Modifier.fillMaxWidth())
          order==null->StatementProblem(state.problem?:503,l,{vm.load(id)}){openPage("login","")}
          else->{
            val shipments=order.subOrders;val label=if(shipments.isEmpty())missing else if(shipments.map{it.status}.distinct().size==1)
                shipmentLabel(shipments.first().status,l) else t("চালানভেদে আলাদা","Varies by shipment")
            when(panel){
             ConfirmPanel.Order->{
               Column(Modifier.fillMaxWidth().padding(top=6.dp,bottom=5.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(9.dp)){
                   Surface(shape=CircleShape,color=Color(0xffe5f6ea)){Box(Modifier.size(57.dp),contentAlignment=Alignment.Center){
                       Icon(Icons.Outlined.CheckCircle,null,tint=Color(0xff19703a),modifier=Modifier.size(34.dp))}}
                   Text(t("আপনার অর্ডার তৈরি হয়েছে","Your order was placed"),fontSize=21.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.Center)
               }
               StatementSection{
                 StatementFact(t("অর্ডার নম্বর","Order number"),order.orderNumber)
                 ConfirmFact(payment,money,"confirmation-payment"){panel=ConfirmPanel.Payment}
                 ConfirmFact(delivery,label,"confirmation-delivery"){panel=ConfirmPanel.Delivery}
                 ConfirmFact(t("রসিদ দেখুন","View receipt"),t("দেখুন","View"),"confirmation-receipt"){panel=ConfirmPanel.Receipt}
               }
             }
             ConfirmPanel.Receipt->{
               Text(receipt,fontSize=20.sp,fontWeight=FontWeight.Bold)
               StatementSection{StatementFact(t("অর্ডার আইডি","Order ID"),order.id);StatementFact(t("অর্ডার নম্বর","Order number"),order.orderNumber)
                 StatementFact(t("অর্ডারের মোট","Order total"),l.money(order.totalAmount));StatementFact(payment,money)
                 val refs=evidence?.matched.orEmpty().mapNotNull{it.transactionId?.takeIf(String::isNotBlank)}.distinct()
                 StatementFact(t("যাচাইকৃত পেমেন্ট রেফারেন্স","Recorded successful payment reference"),refs.joinToString(" · ").ifBlank{missing})}
               StatementNotice(t("এটি বাণিজ্যিক অর্ডারের রসিদ। শুধু অর্ডার তৈরি হওয়া পেমেন্টের প্রমাণ নয়।","This is a commercial order receipt. Placing an order does not prove payment."))
               StatementButton(t("সম্পূর্ণ রসিদ দেখুন","View full receipt")){open("order-receipt")}
             }
             ConfirmPanel.Payment->{
               Text(money,fontSize=20.sp,fontWeight=FontWeight.Bold)
               StatementSection{StatementFact(t("অর্ডার","Order"),order.orderNumber);StatementFact(t("অর্ডারের মোট","Order total"),l.money(order.totalAmount))
                  l.orderDate(order.placedAt)?.let{StatementFact(t("অর্ডারের তারিখ (ঢাকা)","Order date (Dhaka)"),it)}
                  evidence?.matched.orEmpty().forEach{p->HorizontalDivider();StatementFact(l.paymentMethod(p.method)?:missing,l.money(p.amount))
                    p.transactionId?.takeIf(String::isNotBlank)?.let{StatementFact(t("পেমেন্ট রেফারেন্স","Recorded payment reference"),it)}}}
               StatementNotice(t("বর্তমান অবস্থা দেখতে আবার পড়ুন। এতে নতুন পেমেন্ট, অর্ডার বা ডেলিভারি তৈরি হয় না।","Refresh the current status without creating a payment, order, or delivery."))
               if(pageId!="payment-pending"&&evidence?.kind in setOf(ConfirmationMoney.MANUAL_PENDING,ConfirmationMoney.COD_UNPAID,ConfirmationMoney.UNPAID))
                    StatementButton(t("এই অর্ডারের পেমেন্ট অবস্থা দেখুন","Open this order’s payment status")){open("payment-pending")}
               StatementButton(t("এই অর্ডারের অপেক্ষমাণ পেমেন্ট রেকর্ড","Pending attempts on this order")){
                   openPage("payment-pending","orderId="+Uri.encode(order.id)+"&register=attempts")
               }
               StatementButton(t("এই অর্ডারের ব্যর্থ পেমেন্ট রেকর্ড","Failed attempts on this order")){open("payment-failed")}
               StatementButton(t("আবার দেখুন","Read again")){vm.load(id)}
             }
             ConfirmPanel.Delivery->{
               Text(delivery,fontSize=20.sp,fontWeight=FontWeight.Bold)
               if(shipments.isEmpty())StatementNotice(t("কোনো চালানের তথ্য নথিভুক্ত নেই।","No shipment information recorded."))
               shipments.forEach{so->StatementSection{StatementFact(t("চালান","Shipment"),so.id)
                  so.supplier?.companyName?.takeIf(String::isNotBlank)?.let{StatementFact(t("সরবরাহকারী","Supplier"),it)}
                  StatementFact(t("নথিভুক্ত অবস্থা","Recorded status"),shipmentLabel(so.status,l))
                  StatementFact(t("আনুমানিক সরবরাহ (ঢাকা)","Estimated delivery (Dhaka)"),l.orderDate(so.estimatedDelivery)?:missing)}}
               StatementNotice(t("চালানের অবস্থা পেমেন্টের প্রমাণ নয়। তারিখ না থাকলে সরবরাহের প্রতিশ্রুতি নেই।","Shipment status is not payment evidence. An unrecorded date is not a delivery promise."))
             }
            }
          }
       }
    }}
 }
}
private fun shipmentLabel(s:String?,l:StatementLabels):String=when(s){
 "pending"->l.t("অপেক্ষমাণ","Pending");"confirmed"->l.t("নিশ্চিত","Confirmed");"processing"->l.t("প্রক্রিয়াধীন","Processing")
 "packed"->l.t("প্যাক করা","Packed");"shipped"->l.t("পাঠানো হয়েছে","Shipped");"delivered"->l.t("সরবরাহ হয়েছে","Delivered")
 "cancelled"->l.t("বাতিল","Cancelled");"in_transit"->l.t("পরিবহনে","In transit");"returned"->l.t("ফেরত","Returned")
 else->l.t("অবস্থার তথ্য নিশ্চিত নয়","Status not confirmed")
}
@Composable private fun ConfirmFact(label:String,value:String,tag:String,onClick:()->Unit){
    HorizontalDivider();Surface(onClick=onClick,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag(tag),color=Color.Transparent){
        StatementFact(label,value)}
}
