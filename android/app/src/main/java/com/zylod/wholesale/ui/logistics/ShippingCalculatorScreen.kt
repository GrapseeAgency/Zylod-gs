package com.zylod.wholesale.ui.logistics

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ui.home.homeNumber
import com.zylod.wholesale.ui.nav.RouteOwnership
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import java.math.BigDecimal

/** Native 083. Looking up a rate neither chooses a shipping method nor books transport. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShippingCalculatorScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val context=LocalContext.current
    val district=RouteOwnership.queryParam(query,"district")
    val vm:ShippingCalculatorViewModel=viewModel(key="native-shipping-calculator-$pageId-$district"){
        ShippingCalculatorViewModel(context.applicationContext,district)
    }
    val s by vm.state.collectAsStateWithLifecycle()
    val lang=LocalZylodLanguage.current
    val t=lang::choose
    val scroll=rememberScrollState()
    val req=remember{List(3){ FocusRequester() }}
    var volume by rememberSaveable{mutableStateOf(false)}
    LaunchedEffect(s.issue){s.issue?.let{req[it.ordinal].requestFocus()}}
    Scaffold(topBar={ TopAppBar(title={Text(t("শিপিং খরচ হিসাব","Shipping estimate"))},navigationIcon={
        if(onBack!=null) IconButton(onClick=onBack){Icon(Icons.AutoMirrored.Outlined.ArrowBack,t("ফিরে যান","Back"))}
    }) }){pad->
        Column(Modifier.fillMaxSize().padding(pad).imePadding().verticalScroll(scroll).padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)){
            Text(t("গন্তব্য ও ওজন দিয়ে আনুমানিক খরচ দেখুন","Check an estimate for your destination and weight"),
                style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text(t("এটি বুকিং নয়। প্রেরণের জেলা বা কার্টনের সংখ্যা দিয়ে আলাদা ভাড়া এই সেবায় নির্ধারিত হয় না।",
                "This is not a booking. This service does not set a separate rate by origin district or carton count."),
                color=MaterialTheme.colorScheme.onSurfaceVariant)
            FreightField(t("গন্তব্য জেলা","Destination district"),s.district,vm::district,Modifier.focusRequester(req[0]).testTag("freight-district"),
                error=if(s.issue==FreightIssue.District)t("গন্তব্য জেলার নাম লিখুন","Enter a destination district") else null)
            FreightField(t("ওজন (কেজি)","Weight (kg)"),s.weight,vm::weight,Modifier.focusRequester(req[1]).testTag("freight-weight"),true,
                if(s.issue==FreightIssue.Weight)t("০ থেকে ১,০০,০০০ কেজির মধ্যে সঠিক ওজন লিখুন","Enter a weight between 0 and 100,000 kg") else null)
            FreightField(t("পণ্যের মোট মূল্য (৳, ঐচ্ছিক)","Goods subtotal (৳, optional)"),s.subtotal,vm::goods,Modifier.focusRequester(req[2]).testTag("freight-subtotal"),true,
                if(s.issue==FreightIssue.Subtotal)t("শূন্য বা ধনাত্মক টাকার অঙ্ক লিখুন, পয়সাসহ সর্বোচ্চ দুই দশমিক","Enter zero or a positive amount, with at most two decimal places") else null)
            OutlinedButton(onClick={volume=true},modifier=Modifier.heightIn(min=48.dp)){Text(t("মাপ থেকে ওজন হিসাব","Calculate weight from dimensions"))}
            Button(onClick=vm::quote,enabled=s.result!=FreightResult.Loading,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("freight-quote")){
                Text(if(s.result==FreightResult.Loading)t("ভাড়া দেখা হচ্ছে…","Checking rates…") else t("খরচ হিসাব","Calculate estimate"))
            }
            when(val r=s.result){
                FreightResult.Unrequested -> Unit
                FreightResult.Loading -> LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
                is FreightResult.Quoted -> {
                    Text(t("শিপিং কোটের ফল","Available estimates"),modifier=Modifier.testTag("freight-results"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                    val kg=lang.digits(BigDecimal.valueOf(r.input.weight).stripTrailingZeros().toPlainString())
                    Text(r.input.district+" · "+kg+t(" কেজি"," kg")+(r.input.subtotal?.let{" · ৳"+homeNumber(it,lang)}?:""))
                    r.rows.forEach{row->
                        OutlinedCard(Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(4.dp)){
                            Text(row.methodName.orEmpty(),style=MaterialTheme.typography.titleMedium)
                            row.zoneName?.takeIf{it.isNotBlank()}?.let{Text(it)}
                            Text("৳"+homeNumber(requireNotNull(row.price),lang),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
                            if(row.freeShipping==true)Text(t("সার্ভারের হিসাবে এই চালানে ভাড়া মওকুফ","Shipping is waived for this estimate"))
                            row.methodDescription?.takeIf{it.isNotBlank()}?.let{Text(it)}
                            row.estimatedDays?.takeIf{it.isNotBlank()}?.let{Text(t("আনুমানিক সময়: ","Estimated transit: ")+lang.digits(it))}
                        }}
                    }
                    Text(t("অর্ডার নিশ্চিত করার আগে বর্তমান ভাড়া আবার যাচাই করুন।","Recheck current freight before confirming an order."))
                    TextButton(onClick={openPage("delivery-method","")},modifier=Modifier.heightIn(min=48.dp)){Text(t("ডেলিভারির পদ্ধতি দেখুন","View delivery methods"))}
                }
                else -> {
                    Text(when(r){
                        FreightResult.NoRates ->t("এই জেলা ও ওজনের জন্য চালু ভাড়া পাওয়া যায়নি।","No active rates cover this district and weight.")
                        FreightResult.Conflict ->t("এই পথে একাধিক ভাড়া মিলেছে। যাচাই না করে কোনো ভাড়া দেখানো হচ্ছে না।","This lane has conflicting rates. No price can be quoted until reviewed.")
                        FreightResult.Limited ->t("অল্প সময়ে অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।","Too many requests. Try again shortly.")
                        else ->t("বর্তমান ভাড়া যাচাই করা যায়নি। আপনার তথ্য ঠিক আছে; আবার চেষ্টা করুন।","The current rate could not be verified. Your entries are preserved; try again.")
                    },modifier=Modifier.testTag("freight-status"))
                    TextButton(onClick={openPage("submit-ticket","")},modifier=Modifier.heightIn(min=48.dp)){Text(t("সহায়তা নিন","Get help"))}
                }
            }
        }
    }
    if(volume) ModalBottomSheet(onDismissRequest={volume=false}){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().padding(16.dp),
            verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(t("আয়তনভিত্তিক ওজন","Volumetric weight"),style=MaterialTheme.typography.titleLarge)
            Text(t("সেমিতে দৈর্ঘ্য × প্রস্থ × উচ্চতা ÷ ৫,০০০। মাপা ওজন বেশি হলে সেটিই থাকবে।",
                "Length × width × height in cm ÷ 5,000. A higher measured weight is retained."))
            listOf(t("দৈর্ঘ্য (সেমি)","Length (cm)") to s.dimL,t("প্রস্থ (সেমি)","Width (cm)") to s.dimW,t("উচ্চতা (সেমি)","Height (cm)") to s.dimH)
                .forEachIndexed{i,(label,value)->FreightField(label,value,{vm.dims(i,it)},decimal=true)}
            if(s.badDimensions)Text(t("সঠিক মাপ ও ওজন দিন। হিসাবের সীমা ১,০০,০০০ কেজি।","Check all dimensions and the weight; the maximum is 100,000 kg."),color=MaterialTheme.colorScheme.error)
            Button(onClick={if(vm.applyVolume())volume=false},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t("ওজন ব্যবহার করুন","Use chargeable weight"))}
        }
    }
}
@Composable private fun FreightField(label:String,value:String,edit:(String)->Unit,modifier:Modifier=Modifier,decimal:Boolean=false,error:String?=null){
    OutlinedTextField(value=value,onValueChange=edit,label={Text(label)},singleLine=true,isError=error!=null,
        supportingText=if(error!=null){{Text(error)}} else null,
        keyboardOptions=KeyboardOptions(keyboardType=if(decimal) KeyboardType.Decimal else KeyboardType.Text),
        modifier=modifier.fillMaxWidth())
}
