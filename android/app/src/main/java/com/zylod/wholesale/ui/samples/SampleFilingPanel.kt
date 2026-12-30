package com.zylod.wholesale.ui.samples

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.JsonNull

@Composable
private fun AttemptSummary(attempt:NativeSampleAttempt) {
    val p=attempt.payload;val item=p.expectedItem
    Text(item.wireText("productName").orEmpty(),fontWeight=FontWeight.Bold)
    Text("Sample quantity: "+exactQuantityText(p.quantity)+" "+item.wireText("unit"))
    if(item["bundleSize"]!=JsonNull) Text("Pack: "+item["bundleSize"]+" "+item.wireText("baseUnit")+" per bundle")
    val option=listOfNotNull(item.wireText("variantName"),item.wireText("variantValue")).joinToString(": ")
    Text(if(option.isBlank()) "Listing-level sample: no option selected" else "Requested option: "+option)
    item.wireText("variantSku")?.let {Text("Option SKU: "+it)}
    item.wireText("productSku")?.let {Text("Listing SKU: "+it)}
    Text(attempt.addressLabel?.let {"Selected address: "+it} ?: "No address attached; agree delivery separately.")
    Text("This asks the supplier for a sample. It does not place a bulk order, reserve stock or make a payment.")
}

@Composable
fun SampleFilingPanel(id:String?,option:String?,onOpen:(String)->Unit) {
    val app=LocalContext.current.applicationContext
    val vm:SampleFilingViewModel=viewModel(key="native-sample-filing:"+(id ?: "history")+":"+option.orEmpty()) {SampleFilingViewModel(app)}
    val st by vm.state.collectAsStateWithLifecycle()
    var confirmDiscard by remember(id,option) {mutableStateOf(false)}
    LaunchedEffect(id,option){vm.start(id,option)}
    if(id==null && st.pending==null && st.receipt==null && st.error==null) return
    OutlinedCard(Modifier.fillMaxWidth().testTag("sample-filing-panel")) {
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text("Request a supplier sample",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            st.error?.let {Text(it,color=MaterialTheme.colorScheme.error)}
            val receipt=st.receipt;val pending=st.pending;val review=st.review;val listing=st.listing
            when {
                st.loading -> LinearProgressIndicator(Modifier.fillMaxWidth())
                receipt!=null -> {
                    Text("Filing receipt: "+receipt,Modifier.testTag("sample-filing-receipt"))
                    Text("Original filing: requested · Current status: "+(st.currentStatus ?: "not verified"))
                    Button(onClick={onOpen(receipt)},modifier=Modifier.testTag("sample-filing-open")){Text("View recorded request")}
                }
                pending!=null -> {
                    Text("Earlier request awaiting verification")
                    AttemptSummary(pending)
                    Button(onClick=vm::send,enabled=!st.busy,modifier=Modifier.testTag("sample-recover")){Text("Recover the same request")}
                    st.existing?.let {existing->TextButton(onClick={onOpen(existing)}){Text("Check existing request")}}
                    if(confirmDiscard) {
                        Text("This removes only your local retry key. It does not cancel anything the supplier received. Check your request history first.")
                        TextButton(onClick={vm.discard();confirmDiscard=false}){Text("Set aside local retry key")}
                        TextButton(onClick={confirmDiscard=false}){Text("Keep retry key")}
                    } else TextButton(onClick={confirmDiscard=true},enabled=!st.busy){Text("Set aside this attempt…")}
                }
                review!=null -> {
                    Text("Review before requesting",fontWeight=FontWeight.Bold)
                    AttemptSummary(review)
                    Button(onClick=vm::send,enabled=!st.busy,modifier=Modifier.testTag("sample-file-confirm")){Text("Send sample request")}
                    TextButton(onClick=vm::dismissReview,enabled=!st.busy){Text("Edit request")}
                }
                listing!=null -> {
                    Text(listing.wireText("name").orEmpty(),style=MaterialTheme.typography.titleMedium)
                    val item=listing.reviewedSampleItem(st.optionId)
                    val unit=item?.wireText("unit").orEmpty()
                    if(item!=null && item["bundleSize"]!=JsonNull) Text("Pack: "+item["bundleSize"]+" "+item.wireText("baseUnit")+" per bundle")
                    OutlinedTextField(st.quantity,vm::setQuantity,label={Text("Sample quantity ("+unit+")")},singleLine=true,
                        supportingText={Text("1 to 100 purchase units; up to two decimal places.")},isError=sampleFilingQuantity(st.quantity)==null,
                        keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),modifier=Modifier.fillMaxWidth().testTag("sample-filing-quantity"))
                    if(st.options.isNotEmpty() || st.unavailable){
                        var optionPage by remember(listing,option) { mutableIntStateOf(st.options.indexOfFirst {it.wireText("id")==st.optionId}.coerceAtLeast(0)/8) }
                        Text("Choose the requested option",fontWeight=FontWeight.Bold)
                        FilterChip(st.optionId==null && !st.unavailable,{vm.option(null)},label={Text("No option selected · coordinate with supplier")})
                        st.options.drop(optionPage*8).take(8).forEach {v->val vId=v.wireText("id")
                            if(vId!=null) FilterChip(st.optionId==vId,{vm.option(vId)},modifier=Modifier.testTag("sample-filing-option-"+vId),
                                label={Text(listOfNotNull(v.wireText("variantName"),v.wireText("variantValue"),v.wireText("sku")).joinToString(" · "))})
                        }
                        SampleChoicesPages("Options",optionPage,st.options.size){optionPage=it}
                    }
                    var addressPage by remember(st.addresses) {mutableIntStateOf(st.addresses.indexOfFirst {it.id==st.addressId}.coerceAtLeast(0)/8)}
                    Text("Delivery address",fontWeight=FontWeight.Bold)
                    st.addressWarning?.let {Text(it)}
                    FilterChip(st.addressId==null,{vm.address(null)},label={Text("No address · coordinate separately")})
                    st.addresses.drop(addressPage*8).take(8).forEach {ad->ad.id?.let {aId->
                        FilterChip(selected=st.addressId==aId,onClick={vm.address(aId)},modifier=Modifier.testTag("sample-filing-address-"+aId),label={Text(ad.sampleAddressLabel())})
                    }}
                    SampleChoicesPages("Addresses",addressPage,st.addresses.size){addressPage=it}
                    Button(onClick=vm::review,enabled=!st.busy && !st.unavailable && item!=null && sampleFilingQuantity(st.quantity)!=null,
                        modifier=Modifier.testTag("sample-file-review")){Text("Review sample request")}
                    TextButton(onClick={vm.start(id,option)},enabled=!st.busy){Text("Refresh listing and addresses")}
                }
                id!=null -> TextButton(onClick={vm.start(id,option)},enabled=!st.busy){Text("Refresh sample form")}
            }
        }
    }
}

@Composable
private fun SampleChoicesPages(label:String,page:Int,count:Int,onPage:(Int)->Unit) {
    if(count<=8)return
    Text(label+" "+(page*8+1)+"–"+minOf(count,(page+1)*8)+" of "+count)
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        OutlinedButton(onClick={onPage(page-1)},enabled=page>0){Text("Previous")}
        OutlinedButton(onClick={onPage(page+1)},enabled=(page+1)*8<count){Text("Next")}
    }
}
