package com.zylod.wholesale.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.nav.RouteOwnership
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pdp.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

data object BulkEnquiryPageMeta:NativePageMeta(){
    override val pageId="bulk-enquiry"
    override val title="সরবরাহকারীর বিশেষ কোট"
    override val category="Shopping & Products"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Nonbinding reviewed supplier quote request with an exact filing receipt."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("rfq-list","My RFQs"))
}

@Composable
fun BulkEnquiryScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val productKey=RouteOwnership.queryParam(query,"productId").trim()
    val variant=RouteOwnership.queryParam(query,"variantId").ifBlank{null}
    val initial=RouteOwnership.queryParam(query,"quantity")
    val title=zText("সরবরাহকারীর বিশেষ কোট","Supplier quote request")
    val back={if(onBack!=null)onBack()else openPage("cart","")}
    val lang=LocalZylodLanguage.current
    if(productKey.isBlank()){
        PdpPanelFrame("design-041-03-no-product",zText("কোটের জন্য পণ্য বেছে নিন","Choose a listing for a quote"),
            zText("পণ্য খুঁজুন","Browse products"),back,onAction={openPage("all-products","")},headerTitle=title){
            Text(zText("আসল পণ্যের বিশেষ কোট পাঠাতে নির্দিষ্ট পণ্য নির্বাচন করুন।","Choose an actual listing for a nonbinding supplier request."))
        };return
    }
    val context=LocalContext.current
    val vm:BulkRfqViewModel=viewModel(key="bulk-rfq-"+productKey+"-"+variant.orEmpty()){BulkRfqViewModel(context.applicationContext)}
    val st by vm.state.collectAsStateWithLifecycle()
    val expired by SessionManager.expiredTick.collectAsStateWithLifecycle()
    LaunchedEffect(productKey,variant,expired){vm.load(productKey,variant,initial)}
    LaunchedEffect(st.auth){if(st.auth){vm.consumeAuth();openPage("login","")}}
    val receipt=st.receipt
    val review=st.review
    val pending=st.pending
    if(receipt!=null){
        PdpPanelFrame("design-041-03-rfq-receipt",zText("কোটের অনুরোধ রেকর্ড হয়েছে","Quote request recorded"),
            zText("আমার কোট দেখুন","View my RFQs"),back,onAction={openPage("rfq-list","")},headerTitle=title){
            Text("✓",fontSize=32.sp,color=androidx.compose.ui.graphics.Color(0xFF087F4B),fontWeight=FontWeight.Black)
            PdpPanelCard{
                PdpPanelRow(zText("রেফারেন্স","Reference"),receipt.id,"bulk-rfq-receipt-id")
                PdpPanelRow(zText("পরিমাণ","Quantity"),receipt.quantity?.let{lang.digits(exactQuantityText(it))+" "+pdpUnit(receipt.unit)}?:"—","bulk-rfq-receipt-quantity")
                PdpPanelRow(zText("বর্তমান অবস্থা","Current status"),when(receipt.status){
                    "open"->zText("কোটের অপেক্ষায়","Open")
                    "quoted"->zText("কোট পাওয়া গেছে","Quoted")
                    "awarded"->zText("কোট নির্বাচিত","Awarded")
                    "closed"->zText("বন্ধ","Closed")
                    "expired"->zText("সময় শেষ","Expired")
                    else->zText("বাতিল","Cancelled")
                },"bulk-rfq-receipt-status")
            }
            if(st.replayed)Text(zText("আগের রসিদ পাওয়া গেছে। নতুন অনুরোধ পাঠানো হয়নি।","Original receipt recovered; no new request was filed."))
            Text(zText("এটি শুধু কোটের অনুরোধ; কোনো অর্ডার, স্টক সংরক্ষণ বা টাকা নয়।","This is a quote request only; no order, stock reservation, or payment."),fontSize=13.sp)
        };return
    }
    if(review!=null&&pending==null){
        PdpPanelFrame("design-041-03-rfq-review",zText("বিশেষ কোট পর্যালোচনা","Review supplier request"),
            zText("কোটের অনুরোধ পাঠান","Submit quote request"),vm::cancelReview,vm::submit,enabled=st.ready,headerTitle=title){
            PdpPanelCard{
                PdpPanelRow(zText("পণ্য","Product"),review.expectedItem.wireText("productName").orEmpty(),"bulk-rfq-review-product")
                review.expectedItem.wireText("variantSku")?.let{PdpPanelRow("SKU",it,"bulk-rfq-review-sku")}
                PdpPanelRow(zText("পরিমাণ","Quantity"),lang.digits(exactQuantityText(review.quantity))+" "+pdpUnit(review.unit),"bulk-rfq-review-quantity")
                review.deliveryCity?.let{PdpPanelRow(zText("ডেলিভারি এলাকা","Requested delivery area"),it,"bulk-rfq-review-city")}
                review.deadline?.let{PdpPanelRow(zText("কোটের সময়সীমা","Quote deadline"),lang.digits(it),"bulk-rfq-review-deadline")}
                Text(review.description,modifier=Modifier.padding(vertical=10.dp),fontSize=13.sp)
            }
            Text(zText("সরবরাহকারী পরবর্তী কোটে বাস্তব মূল্য ও শর্ত জানাবেন। এখন কোনো অর্ডার বা টাকা তৈরি হবে না।","Supplier may provide actual terms and price later. This creates no order or payment."),fontSize=13.sp)
        };return
    }
    PdpPanelFrame("design-041-03-bulk-enquiry",zText("বিশেষ চাহিদার কোট নিন","Request a special quote"),
        zText("পর্যালোচনা করুন","Review request"),back,vm::openReview,enabled=st.ready,headerTitle=title){
        if(pending!=null)PdpPanelCard{
            Text(zText("আগের কোটের অনুরোধ যাচাই করুন","Check original quote request"),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=10.dp))
            PdpPanelRow(zText("পণ্য","Product"),pending.request.expectedItem.wireText("productName").orEmpty(),"bulk-rfq-pending-product")
            PdpPanelRow(zText("পরিমাণ","Quantity"),lang.digits(exactQuantityText(pending.request.quantity))+" "+pdpUnit(pending.request.unit),"bulk-rfq-pending-qty")
            OutlinedButton(onClick=vm::recover,enabled=!st.filing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bulk-rfq-recover")){
                Text(zText("রসিদ যাচাই করুন","Check receipt"))}
            if(st.notFound)Button(onClick=vm::retry,enabled=!st.filing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bulk-rfq-retry")){
                Text(zText("একই অনুরোধ আবার পাঠান","Retry original request"))}
        }
        st.message?.let{Text(when(it){
            "buyer_required"->zText("ক্রেতা অ্যাকাউন্ট প্রয়োজন।","A buyer account is required.")
            "changed"->zText("পণ্যের শর্ত বদলেছে। নতুন করে পর্যালোচনা করুন।","Listing terms changed; review current terms again.")
            "not_found"->zText("আগের রসিদ নেই। একই অনুরোধ আবার পাঠাতে পারেন।","No original receipt; you may explicitly retry.")
            else->zText("আগের অনুরোধ যাচাই করুন।","Check the original request.")
        },color=MaterialTheme.colorScheme.error)}
        if(st.journalError)Text(zText("আগের অনুরোধ যাচাই করা যায়নি।","Cannot verify earlier requests."),color=MaterialTheme.colorScheme.error)
        if(st.loading)CircularProgressIndicator()
        if(st.error||st.journalError){
            OutlinedButton(onClick={vm.load(productKey,variant,initial)},enabled=!st.filing){Text(zText("বর্তমান তথ্য আবার দেখুন","Retry current listing"))}
        }
        st.product?.let{product->
            PdpPanelCard{
                PdpPanelRow(zText("পণ্য","Product"),product.name,"bulk-rfq-product")
                PdpPanelRow(zText("একক","Purchase unit"),pdpUnit(wholesaleOrderUnit(product.unit,product.bundleSize)),"bulk-rfq-unit")
                product.bundleSize?.takeIf{it>1}?.let{PdpPanelRow(zText("প্রতি প্যাকে","Per pack"),lang.digits(exactQuantityText(it))+" "+pdpUnit(product.unit?:"unit"),"bulk-rfq-pack")}
            }
            if(product.variants.isNotEmpty())PdpPanelCard{
                Text(zText("আসল ভ্যারিয়েন্ট","Exact option"),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
                product.variants.forEach{option->
                    val known=validRecordedVariantIdentity(option.variantName,option.variantValue,option.skuWire)
                    Row(Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bulk-rfq-option-"+option.id)
                        .selectable(st.variant==option.id,enabled=known&&pending==null&&!st.filing,role=Role.RadioButton,onClick={vm.variant(option.id)}),
                        verticalAlignment=Alignment.CenterVertically){
                        RadioButton(st.variant==option.id,onClick=null,enabled=known)
                        Column(Modifier.weight(1f)){
                            Text(listOfNotNull(option.variantName,option.variantValue).joinToString(": "))
                            recordedSku(option.skuWire)?.let{Text("SKU "+it,fontSize=12.sp)}
                        }
                    }
                }
            }
            OutlinedTextField(value=lang.digits(st.quantity),onValueChange=vm::quantity,enabled=pending==null&&!st.filing,
                singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),
                label={Text(zText("অনুরোধের পরিমাণ","Requested quantity"))},modifier=Modifier.fillMaxWidth().testTag("bulk-rfq-quantity"))
            OutlinedTextField(value=st.description,onValueChange=vm::description,enabled=pending==null&&!st.filing,
                label={Text(zText("বিশেষ নির্দেশনা ও চাহিদা","Requirements and instructions"))},minLines=3,
                modifier=Modifier.fillMaxWidth().testTag("bulk-rfq-description"))
            OutlinedTextField(value=st.city,onValueChange=vm::city,enabled=pending==null&&!st.filing,singleLine=true,
                label={Text(zText("প্রস্তাবিত ডেলিভারি এলাকা (ঐচ্ছিক)","Requested delivery area (optional)"))},
                modifier=Modifier.fillMaxWidth().testTag("bulk-rfq-city"))
            OutlinedTextField(value=lang.digits(st.deadline),onValueChange=vm::deadline,enabled=pending==null&&!st.filing,singleLine=true,
                label={Text(zText("কোটের সময়সীমা (ঐচ্ছিক)","Quoting deadline (optional)"))},placeholder={Text("YYYY-MM-DD")},
                modifier=Modifier.fillMaxWidth().testTag("bulk-rfq-deadline"))
            if(st.request==null)Text(zText("সঠিক ভ্যারিয়েন্ট, সর্বোচ্চ ১০,০০০ পরিমাণ ও চাহিদা লিখুন।","Choose an exact option, valid quantity up to 10,000, and requirements."),
                fontSize=12.sp,color=MaterialTheme.colorScheme.error)
            Text(zText("চাহিদার পরিমাণ বর্তমান স্টক বা ক্রয় শর্তের বাইরে হলেও কোট চাওয়া যায়। এটি কোনো স্টক সংরক্ষণ নয়।","A special quote can request quantities outside current stock or purchase terms; this does not reserve stock."),fontSize=12.sp)
        }
    }
}
