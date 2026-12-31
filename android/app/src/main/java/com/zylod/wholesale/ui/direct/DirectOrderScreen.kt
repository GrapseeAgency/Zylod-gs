package com.zylod.wholesale.ui.direct

import android.content.Context
import android.content.SharedPreferences
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.checkout.CheckoutPlacedPanel
import com.zylod.wholesale.ui.home.homeUnit
import com.zylod.wholesale.ui.paychoice.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage

private val paper=Color(0xfffbfaf9);private val panel=Color(0xfffffdfb);private val rule=Color(0xffe6dfdb)
private val ink=Color(0xff211911);private val red=Color(0xffc90019)
@Composable private fun Block(content:@Composable ColumnScope.()->Unit){
 Surface(modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(13.dp),color=panel,contentColor=ink,border=BorderStroke(1.dp,rule)){
    Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp),content=content)
 }
}
@Composable private fun Line(label:String,value:String){
 Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp)){
    Text(label,Modifier.weight(1f),fontSize=14.sp,color=Color(0xff71665d))
    Text(value,Modifier.weight(1f),fontSize=15.sp,fontWeight=FontWeight.Bold,textAlign=androidx.compose.ui.text.style.TextAlign.End)
 }
}
@Composable internal fun DirectOrderScreen(onBack:(()->Unit)?,open:(String,String)->Unit,query:String) {
 val ctx=LocalContext.current.applicationContext;val l=LocalZylodLanguage.current;val t=l::choose
 val vm:DirectOrderViewModel=viewModel(key="native-direct-order:"+query){DirectOrderViewModel(ctx,query)}
 val s by vm.state.collectAsStateWithLifecycle()
 var pay by rememberSaveable(query){mutableStateOf(false)};var details by rememberSaveable(query){mutableStateOf(false)}
 var menu by remember{mutableStateOf(false)}
 DisposableEffect(vm){
    val cfg=ctx.getSharedPreferences("zylod_config",Context.MODE_PRIVATE);val secure=ZylodApp.instance.securePrefs
    val change=SharedPreferences.OnSharedPreferenceChangeListener{_,k->
        if(k=="auth_token"||k=="native_base_url") {pay=false;details=false;vm.rebind()}
    }
    secure.registerOnSharedPreferenceChangeListener(change);cfg.registerOnSharedPreferenceChangeListener(change)
    vm.open();onDispose{secure.unregisterOnSharedPreferenceChangeListener(change);cfg.unregisterOnSharedPreferenceChangeListener(change)}
 }
 val back:()->Unit={if(pay)pay=false else if(details&&!s.pending&&s.order==null)details=false else onBack?.invoke()}
 BackHandler(enabled=pay||details&&!s.pending&&s.order==null,onBack=back)
 LaunchedEffect(s.product,s.reviewed,s.pending){if(!s.reviewed&&s.product!=null&&!s.pending){details=false;pay=false}}
 val paymentBasis=s.basis
 if(pay&&paymentBasis!=null&&vm.sessionCurrent()){
    OrdinaryPaymentScreen(false,{pay=false},open,paymentBasis,accept={c,b,_->vm.payment(c,b);pay=false},inner=true);return
 }
 val confirmed=s.order
 if(confirmed!=null&&vm.sessionCurrent()){CheckoutPlacedPanel(confirmed,open);return}
 val err=when(s.issue){
    DirectIssue.LOGIN->t("এই অর্ডারের ক্রেতা অ্যাকাউন্টে লগইন করুন।","Sign in as the buyer for this order.")
    DirectIssue.ROLE->t("এই কাজের জন্য ক্রেতা অ্যাকাউন্ট প্রয়োজন।","A buyer account is required.")
    DirectIssue.ROUTE->t("পণ্য বা পরিমাণ সঠিক নয়। পণ্যের পৃষ্ঠা থেকে আবার শুরু করুন।","This link has no exact selection. Start from the product.")
    DirectIssue.READ->t("তথ্য পড়া যায়নি। সংযোগ পরীক্ষা করে আবার দেখুন।","Could not read current information. Check your connection.")
    DirectIssue.CHANGED->t("পণ্য, বিকল্প বা মূল্য বদলেছে, অথবা আগের নির্বাচন আর যাচাই করা যাচ্ছে না। বর্তমান তথ্য দেখুন।","The selection changed or its previous review is unavailable. Review current terms.")
    DirectIssue.ADDRESS->t("ঠিকানা বদলেছে। আবার বেছে নিন।","The address changed. Select it again.")
    DirectIssue.QUOTE->t("ডেলিভারি চার্জ বদলেছে বা পড়া যায়নি। ঠিকানা বেছে আবার দেখুন।","The delivery rate changed or could not be read. Check the address and rate again.")
    DirectIssue.PAYMENT->t("পেমেন্টের শর্ত বদলেছে। আবার পদ্ধতি বেছে নিন।","Payment eligibility changed. Review the payment method again.")
    DirectIssue.PENDING,DirectIssue.UNKNOWN->t("আগের অর্ডারটির ফল নিশ্চিত নয়। রসিদ খুঁজলে নতুন অর্ডার বা পেমেন্ট হবে না।","The previous outcome is unconfirmed. Checking its receipt cannot create an order or payment.")
    DirectIssue.MISSING->t("এখনও রসিদ নথিভুক্ত নেই। অর্ডার বাতিল ধরে নেবেন না; পরে আবার দেখুন।","No receipt is recorded yet. This does not mean cancellation. Check again later.")
    DirectIssue.CONFLICT->t("আগের অনুরোধের সঙ্গে রসিদ মিলছে না। আমার অর্ডার দেখুন।","The original request does not match the receipt. Check My Orders.")
    DirectIssue.REJECTED->t("সার্ভার এই শর্তে অর্ডার গ্রহণ করেনি। বর্তমান তথ্য আবার দেখুন।","These terms were rejected. Review current details before a new order.")
    DirectIssue.DISK->t("সংরক্ষিত অর্ডারের তথ্য যাচাই করা যায়নি। নতুন অর্ডার জমা হয়নি।","The saved filing could not be verified. No new order was submitted by this check.")
    null->null
 }
 val p=s.product
 Scaffold(containerColor=paper,contentColor=ink,topBar={
    Column{
        Row(Modifier.fillMaxWidth().heightIn(min=55.dp).padding(horizontal=5.dp),verticalAlignment=Alignment.CenterVertically){
            IconButton(back){Icon(Icons.AutoMirrored.Outlined.ArrowBack,t("ফিরুন","Back"))}
            Text(t("এখনই কিনুন","Buy Now"),Modifier.weight(1f),fontSize=21.sp,fontWeight=FontWeight.Bold)
            Box{IconButton({menu=true}){Icon(Icons.Outlined.MoreHoriz,t("আরও","More"))}
                DropdownMenu(menu,{menu=false}){DropdownMenuItem({Text(t("আমার অর্ডার","My Orders"))},{menu=false;open("orders","")})}}
        };HorizontalDivider(color=rule)
    }
 },bottomBar={
    if(p!=null&&!s.pending) Surface(color=panel){Column{
        HorizontalDivider(color=rule)
        Button({if(!details){vm.review();details=true}else vm.submit()},
          Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal=14.dp,vertical=9.dp).heightIn(min=48.dp).testTag("direct-order-continue"),
          enabled=!s.busy&&(!details||s.ready),shape=RoundedCornerShape(13.dp),colors=ButtonDefaults.buttonColors(containerColor=red)){
           Text(if(!details)t("চেকআউট","Checkout") else t("অর্ডার জমা দিন","Place order"),fontWeight=FontWeight.Bold)
        }
    }}
 }) {pad->
    key(details){Column(Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(horizontal=14.dp,vertical=11.dp),
      verticalArrangement=Arrangement.spacedBy(10.dp)){
        Text(t("একটি পণ্যের অর্ডার নিশ্চিত করুন","Review your single-product order"),fontSize=20.sp,fontWeight=FontWeight.Bold)
        if(s.busy)LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
        if(err!=null)Text(err,color=ink,modifier=Modifier.testTag("direct-issue"))
        if(s.pending){
            Button({vm.recover()},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("direct-receipt"),enabled=!s.busy){Text(t("আগের রসিদ খুঁজুন","Check original receipt"))}
            TextButton({open("orders","")}){Text(t("আমার অর্ডার","My Orders"))}
        }
        if(s.issue==DirectIssue.LOGIN)TextButton({open("login","")}){Text(t("লগইন","Sign in"))}
        if(p==null&&!s.pending&&!s.busy&&s.issue!=DirectIssue.ROLE&&s.issue!=DirectIssue.ROUTE){
            OutlinedButton(vm::load,Modifier.heightIn(min=48.dp)){Text(t("আবার দেখুন","Check again"))}
        }
        if(p!=null&&vm.sessionCurrent()){
           val item=p.line.expectedItem;val title=item.wireText("productName").orEmpty()
           val pack=item["bundleSize"]?.toString()?.toDoubleOrNull()
           val baseUnit=homeUnit(item.wireText("baseUnit").orEmpty(),l)
           val per=if(pack!=null)t("প্যাক","pack")else baseUnit
           val count=l.digits(exactQuantityText(p.line.quantity));val unitPrice=l.digits(exactQuantityText(p.line.expectedUnitPrice))
           val goods=directGoods(p.line.quantity,p.line.expectedUnitPrice)?.toPlainString()?.let(l::digits)
           Block {Row(horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically){
               if(p.photo!=null)AsyncImage(p.photo,null,Modifier.size(80.dp,54.dp).clip(RoundedCornerShape(9.dp)),contentScale=ContentScale.Crop)
               Column{Text(title,fontWeight=FontWeight.Bold,fontSize=16.sp);Text(t("পাইকারি অর্ডার","Wholesale order"),fontSize=14.sp)}
           }}
           Block {
               Line(title,"$count $per")
               if(p.line.variantId!=null)Line(item.wireText("variantName").orEmpty(),listOfNotNull(item.wireText("variantValue"),item.wireText("variantSku")).joinToString(" · "))
               if(pack!=null)Line(t("প্রতি প্যাক","Per pack"),l.digits(exactQuantityText(pack))+" "+baseUnit)
               HorizontalDivider(color=rule)
               Line(t("পণ্যের মূল্য","Merchandise"),"৳"+goods.orEmpty())
               Line(t("প্রতি ","Per ")+per,"৳"+unitPrice)
               HorizontalDivider(color=rule)
               Line(t("ডেলিভারি","Delivery"),when{ s.rate!=null->"৳"+l.digits(exactQuantityText(s.rate!!.price));s.separate->t("আলাদা","Separate");else->t("ঠিকানা অনুযায়ী","Based on address")})
           }
           if(details){
             Block{
                Text(t("ডেলিভারির ঠিকানা","Delivery address"),fontWeight=FontWeight.Bold)
                if(s.addresses.isEmpty())Text(t("কোনো ঠিকানা নেই।","No saved addresses."))
                s.addresses.forEach{a->val usable=com.zylod.wholesale.ui.address.addressVersion.matches(a.revision.orEmpty())
                    OutlinedButton({vm.address(a)},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("direct-address-"+a.id),
                      enabled=!s.busy&&usable){Text((if(s.address==a)"✓ " else "")+listOfNotNull(a.label,a.contactName,a.addressLine1,a.upazila,a.district).filter{it.isNotBlank()}.joinToString(" · "))}
                }
                TextButton({open("address-book","")}){Text(t("ঠিকানার তালিকা","Manage addresses"))}
                TextButton({details=false;vm.load()},enabled=!s.busy){Text(t("বর্তমান তথ্য আবার দেখুন","Refresh current details"))}
             }
             if(s.address!=null&&s.quoted)Block{
                Text(t("ডেলিভারি পদ্ধতি","Delivery method"),fontWeight=FontWeight.Bold)
                if(s.rates.isEmpty())Text(t("এই চালানের জন্য নিশ্চিত ভাড়া পাওয়া যায়নি।","No confirmed quote is available for this shipment."))
                s.rates.forEach{q->OutlinedButton({vm.freight(q)},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("direct-freight-"+q.methodId),enabled=!s.busy){
                    Text((if(s.rate==directQuote(q))"✓ " else "")+q.methodName+" · ৳"+l.digits(exactQuantityText(q.price)))}}
                OutlinedButton({vm.freight(null)},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("direct-separate"),enabled=!s.busy){
                    Text((if(s.separate)"✓ " else "")+t("আলাদা ভাড়া সরবরাহকারীর সঙ্গে ঠিক করব","I accept arranging separate freight with the supplier"))}
             }
             if(paymentBasis!=null)Block{
                Line(t("ছাড়ের আগে পরিমাণ","Amount before discounts"),"৳"+l.digits(exactQuantityText(paymentBasis.payable)))
                if(s.separate)Text(t("আলাদা ডেলিভারির ভাড়া এই পরিমাণে নেই।","Separate delivery charges are not included."))
                val name=when(s.method){Choice.Bank->t("ব্যাংক ট্রান্সফার","Bank transfer");Choice.Bkash->t("বিকাশ","bKash");Choice.Nagad->t("নগদ","Nagad");Choice.Wallet->t("ওয়ালেট","Wallet");Choice.Cod->t("ক্যাশ অন ডেলিভারি","Cash on delivery");null->t("বেছে নিন","Choose")}
                OutlinedButton({pay=true},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("direct-payment"),enabled=!s.busy){Text(t("পেমেন্ট: ","Payment: ")+name)}
             }
           }
        }
    }}
 }
}
