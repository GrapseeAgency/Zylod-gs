package com.zylod.wholesale.ui.logistics

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.ui.auth.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

@Composable internal fun PublicWarehouseScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val context=LocalContext.current;val lang=LocalZylodLanguage.current
    val vm:PublicWarehouseViewModel=viewModel(key="public-facilities-"+pageId){PublicWarehouseViewModel(context.applicationContext)}
    val s by vm.state.collectAsStateWithLifecycle()
    val chooser=s.view==FacilityView.FILTER;val detail=s.view==FacilityView.DETAIL
    var pending by rememberSaveable{mutableStateOf<String?>(null)}
    LaunchedEffect(query,pageId){val uri=Uri.parse("https://placeholder.invalid/?"+query.removePrefix("?"));vm.reset(uri.getQueryParameter("q").orEmpty(),uri.getQueryParameter("district"))}
    BackHandler(chooser||detail){vm.back()}
    AuthReferenceFrame(if(pageId=="fulfillment-center")zText("পণ্য পাঠানোর কেন্দ্র","Dispatch locations")else zText("গুদাম খুঁজুন","Find warehouses"),
        if(chooser||detail)({vm.back()})else onBack,
        if(chooser)zText("নির্বাচন করুন","Apply filter")else if(detail)zText("ফিরে যান","Back")else zText("গুদাম ফিল্টার","Filter warehouses"),
        {if(chooser)vm.apply(pending)else if(detail)vm.back()else{pending=s.district;vm.filter()}}){
        if(chooser){
            Text(zText("গুদাম ফিল্টার","Warehouse filters"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
            Text(zText("জেলা","District"),fontWeight=FontWeight.Bold)
            val options=listOf<String?>(null)+s.shelf.districts
            options.forEachIndexed{index,d->
                OutlinedButton({pending=d},Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("warehouse-district-"+index)){
                    Text((if(pending==d)"✓ " else "")+(d?:zText("সব জেলা","All districts")))
                }
            }
            Text(zText("শুধু প্রকাশিত সক্রিয় ঠিকানা। এখান থেকে পিকআপ বা মজুত নিশ্চিত করা হয় না।","Only active public locations. These are not pickup or stock reservations."))
        }else if(detail){
            Text(zText("গুদামের বিস্তারিত","Warehouse details"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
            when{
                s.busy->LinearProgressIndicator(Modifier.fillMaxWidth())
                s.issue==FacilityIssue.DETAIL->{AuthReferenceStatus(zText("প্রকাশিত ঠিকানা যাচাই করা যায়নি।","Could not check the current public address."));AuthReferenceLink(zText("আবার চেষ্টা","Retry"),vm::retry)}
                s.selected==null->AuthReferenceStatus(zText("এই ফলের অবস্থান বদলেছে বা এটি আর প্রকাশিত নেই। তালিকা নতুন করে খুলুন।","This result moved or is no longer public. Reopen the directory."))
                else->s.selected?.let{r->
                    FacilityBox{Text(r.name,fontWeight=FontWeight.Bold,modifier=Modifier.testTag("warehouse-detail-name"));Text(r.companyName);Text(r.address().ifEmpty{zText("ঠিকানা প্রকাশিত নেই","No published address")})}
                    Text(zText("খোলার সময়, গুদামের মজুত বা পিকআপের অনুমতি এই তালিকায় প্রকাশিত হয় না।","This directory does not publish operating hours, warehouse stock or collection permission."))
                    AuthReferenceLink(zText("সরবরাহকারীর দোকান","Supplier storefront"),{openPage("seller-storefront","supplierId="+Uri.encode(r.supplierId))},Modifier.testTag("warehouse-store"))
                    AuthReferenceLink(zText("শিপিং খরচ যাচাই","Check shipping costs"),{openPage("shipping-calculator","")})
                }
            }
        }else{
            Text(zText("প্রকাশিত গুদামের অবস্থান","Public warehouse locations"),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
            AuthReferenceField(zText("গুদাম খুঁজুন","Search warehouses"),s.query,vm::search,zText("গুদাম, সরবরাহকারী বা এলাকা","Warehouse, supplier or area"),"warehouse-search")
            AuthReferenceLink((s.district?:zText("সব জেলা","All districts"))+" · "+lang.digits(s.shelf.total.toString()),{pending=s.district;vm.filter()},Modifier.testTag("warehouse-filter"))
            when(s.issue){
                FacilityIssue.CHANGED->AuthReferenceStatus(zText("তালিকা বদলেছে। প্রথম পৃষ্ঠা থেকে নতুন ফল দেখানো হচ্ছে।","Directory changed. Showing new results from page one."),false)
                FacilityIssue.FIRST,FacilityIssue.NEXT->{AuthReferenceStatus(zText("তালিকা লোড হয়নি।","Could not load this page."));AuthReferenceLink(zText("আবার চেষ্টা","Retry"),vm::retry)}
                else->Unit
            }
            if(s.busy)LinearProgressIndicator(Modifier.fillMaxWidth())
            if(!s.busy&&s.shelf.rows.isEmpty()&&s.issue !in setOf(FacilityIssue.FIRST,FacilityIssue.NEXT))Text(zText("প্রকাশিত গুদাম পাওয়া যায়নি। অন্য জেলা বা নাম দিয়ে দেখুন।","No public locations found. Try another district or name."),Modifier.testTag("warehouse-empty"))
            s.shelf.rows.forEach{entry->key(entry.row.id){val r=entry.row
                FacilityBox{Text(r.name,fontWeight=FontWeight.Bold);Text(r.companyName);Text(listOf(r.city,r.district).filter(String::isNotBlank).distinct().joinToString(", "))
                    AuthReferenceLink(zText("গুদামের তথ্য","Warehouse information"),{vm.detail(entry)},Modifier.testTag("warehouse-open-"+r.id))}
            }}
            if(s.shelf.next!=null)AuthReferenceLink(zText("আরও গুদাম দেখুন","More warehouses"),vm::more,Modifier.testTag("warehouse-more"),enabled=!s.busy)
        }
    }
}
@Composable private fun FacilityBox(content:@Composable ColumnScope.()->Unit){
    Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,MaterialTheme.colorScheme.outlineVariant),modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(5.dp),content=content)
    }
}
