package com.zylod.wholesale.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.nav.RouteOwnership
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pdp.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import java.math.BigDecimal

data object QuickOrderPageMeta:NativePageMeta(){
    override val pageId="quick-order"
    override val title="দ্রুত অর্ডার"
    override val category="Shopping & Products"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Find the exact seller SKU or explicitly select a real catalog listing. Review every line before adding."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("cart","Cart"))
}
@Composable private fun quickError(code:String)=when(code){
    "quantity"->zText("সর্বোচ্চ ১০,০০০ পর্যন্ত দুই দশমিক ঘরের সঠিক পরিমাণ দিন।","Enter an exact quantity up to 10,000 with at most two decimals.")
    "not_found"->zText("এই কোড বা নামের আসল পণ্য পাওয়া যায়নি।","No live listing matches this code or name.")
    "duplicate"->zText("একই SKU ও ভ্যারিয়েন্ট ইতিমধ্যে নির্বাচিত, বা ৫০ লাইনের সীমা পূর্ণ।","Exact option already selected, or 50-line limit reached.")
    "not_found_receipt"->zText("আগের রসিদ নেই। একই অনুরোধ আবার পাঠাতে পারেন।","Original receipt not found; explicitly retry the same action.")
    "recover"->zText("আগের কার্ট কার্যক্রমের রসিদ যাচাই করুন।","Check original cart-action receipt.")
    "buyer_required"->zText("ক্রেতা অ্যাকাউন্ট প্রয়োজন।","Buyer account required.")
    else->zText("বর্তমান তথ্য যাচাই করা যায়নি। আবার চেষ্টা করুন।","Unable to verify current terms. Try again.")
}
@Composable private fun qMoney(price:Double)=LocalZylodLanguage.current.digits(pdpExactBdt(price))
@Composable private fun qQuantity(line:PdpCartLine)=LocalZylodLanguage.current.digits(exactQuantityText(line.quantity))+" "+pdpUnit(line.expectedItem.wireText("unit")?:"unit")
@Composable private fun qTotal(lines:List<PdpCartLine>):String{
    val subtotal=lines.fold(BigDecimal.ZERO){sum,row->sum+BigDecimal.valueOf(row.quantity)*BigDecimal.valueOf(row.expectedUnitPrice)}
    return LocalZylodLanguage.current.digits("৳"+subtotal.stripTrailingZeros().toPlainString())
}
@Composable private fun quickLineCard(line:PdpCartLine,tag:String){
    PdpPanelCard{
        Text(line.expectedItem.wireText("productName").orEmpty(),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
        (line.expectedItem.wireText("variantSku")?:line.expectedItem.wireText("productSku"))?.let{PdpPanelRow("SKU",it,tag+"-sku")}
        PdpPanelRow(zText("পরিমাণ","Quantity"),qQuantity(line),tag+"-quantity")
        PdpPanelRow(zText("প্রতি এককের মূল্য","Unit price"),qMoney(line.expectedUnitPrice),tag+"-price")
    }
}

@Composable
fun QuickOrderScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val context=LocalContext.current
    val vm:QuickOrderViewModel=viewModel(key="native-quick-order"){QuickOrderViewModel(context.applicationContext)}
    val st by vm.state.collectAsStateWithLifecycle()
    val expired by SessionManager.expiredTick.collectAsStateWithLifecycle()
    val initialSku=RouteOwnership.queryParam(query,"sku")
    var initialApplied by rememberSaveable(initialSku){mutableStateOf(false)}
    LaunchedEffect(expired){vm.start()}
    LaunchedEffect(st.loading,initialSku){if(!st.loading&&!initialApplied&&initialSku.isNotBlank()){initialApplied=true;vm.query(initialSku)}}
    LaunchedEffect(st.login){if(st.login){vm.consumeLogin();openPage("login","")}}
    val lang=LocalZylodLanguage.current
    val title=zText("দ্রুত অর্ডার","Quick order")
    val back={if(onBack!=null)onBack()else openPage("cart","")}
    val receipt=st.receipt
    val review=st.review
    val pending=st.pending
    val candidate=st.candidate
    if(receipt!=null){
        PdpPanelFrame("design-042-02-quick-receipt",zText("কার্ট কার্যক্রমের রসিদ","Cart action receipt"),
            zText("কার্ট দেখুন","View cart"),vm::dismissReceipt,onAction={vm.dismissReceipt();openPage("cart","")},headerTitle=title){
            val accepted=receipt.count{it.second.status!="rejected"}
            Text(zText("গৃহীত লাইন","Accepted lines")+": "+lang.digits(accepted.toString())+"/"+lang.digits(receipt.size.toString()),fontWeight=FontWeight.Bold,modifier=Modifier.testTag("quick-receipt-count"))
            if(st.historical)Text(zText("আগের রসিদ পুনরুদ্ধার হয়েছে; আবার কিছু যোগ করা হয়নি।","Original receipt recovered; no repeated addition."))
            receipt.forEach{(line,result)->
                PdpPanelCard{
                    Text(line.expectedItem.wireText("productName").orEmpty(),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
                    PdpPanelRow(zText("অনুরোধের পরিমাণ","Requested quantity"),qQuantity(line),"quick-receipt-qty-"+line.productId)
                    PdpPanelRow(zText("ফল","Result"),when(result.status){
                        "added"->zText("কার্টে যোগ হয়েছে","Added")
                        "merged"->zText("আগের লাইনে যোগ হয়েছে","Merged")
                        else->zText("গৃহীত হয়নি","Rejected")
                    },"quick-receipt-result-"+line.productId)
                    result.cartItemId?.let{PdpPanelRow(zText("কার্ট লাইন আইডি","Recorded cart item"),it,"quick-receipt-id-"+line.productId)}
                    if(result.status=="rejected")Text(result.reason.orEmpty(),color=MaterialTheme.colorScheme.error,fontSize=12.sp)
                }
            }
            Text(zText("কোনো অর্ডার তৈরি হয়নি। বর্তমান কার্টে পরিবহন ও পরিমাণ আবার যাচাই করুন।","No order was placed. Open current cart to review quantities and future shipping."),fontSize=13.sp)
            if(accepted<receipt.size)OutlinedButton(onClick=vm::dismissReceipt,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("ব্যর্থ লাইন আবার পর্যালোচনা","Review rejected lines"))}
        };return
    }
    if(review!=null&&pending==null){
        PdpPanelFrame("design-042-02-quick-review",zText("দ্রুত অর্ডারের সারি পর্যালোচনা","Review quick order lines"),
            zText("কার্টে যোগ করুন","Add to cart"),vm::cancelReview,vm::submit,enabled=st.ready,headerTitle=title){
            review.forEachIndexed{i,line->quickLineCard(line,"quick-review-$i")}
            PdpPanelCard{
                PdpPanelRow(zText("লাইন","Lines"),lang.digits(review.size.toString()),"quick-review-count")
                PdpPanelRow(zText("পণ্যের মোট (আনুমানিক)","Goods subtotal (estimate)"),qTotal(review),"quick-review-total")
            }
            Text(zText("প্রত্যেক লাইন আলাদা যাচাই হবে। কার্টে আগের পরিমাণ, কুপন বা ডেলিভারির হিসাব এখানে নেই।","Each line is verified separately. Existing cart merges, coupons and shipping are not included."),fontSize=13.sp)
        };return
    }
    if(candidate!=null){
        val option=candidate.option
        val p=candidate.product
        val line=candidate.line
        val can=st.canEdit&&line!=null
        PdpPanelFrame("design-042-01-quick-choice",zText("নির্বাচিত পণ্য যাচাই করুন","Confirm exact listing"),
            zText("লাইন যোগ করুন","Add line"),vm::cancelCandidate,vm::addCandidate,enabled=can,headerTitle=title){
            PdpPanelCard{
                Text(candidate.name,fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=10.dp))
                Text(option?.supplierName?:p?.supplier?.companyName.orEmpty(),fontSize=12.sp)
                (option?.variantSku?:option?.productSku)?.let{PdpPanelRow("SKU",it,"quick-candidate-sku")}
                if(option?.variantName!=null)PdpPanelRow(zText("ভ্যারিয়েন্ট","Option"),listOfNotNull(option.variantName,option.variantValue).joinToString(": "),"quick-candidate-option")
            }
            if(p!=null&&p.variants.isNotEmpty())PdpPanelCard{
                Text(zText("আসল ভ্যারিয়েন্ট বেছে নিন","Choose actual option"),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
                p.variants.forEach{v->
                    val ok=p.purchaseIssue(exactQuantityText(p.moq),v.id)==null
                    Row(Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("quick-option-"+v.id)
                        .selectable(candidate.variant==v.id,enabled=ok&&st.canEdit,role=Role.RadioButton,onClick={vm.candidateVariant(v.id)}),verticalAlignment=Alignment.CenterVertically){
                        RadioButton(candidate.variant==v.id,onClick=null,enabled=ok)
                        Column(Modifier.weight(1f)){Text(listOfNotNull(v.variantName,v.variantValue).joinToString(": "));recordedSku(v.skuWire)?.let{Text("SKU "+it,fontSize=11.sp)}}
                    }
                }
            }
            OutlinedTextField(value=lang.digits(candidate.quantity),onValueChange=vm::candidateQuantity,enabled=st.canEdit,
                singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),
                label={Text(zText("পরিমাণ","Quantity"))},modifier=Modifier.fillMaxWidth().testTag("quick-candidate-quantity"))
            if(option!=null){
                PdpPanelCard{
                    PdpPanelRow(zText("ন্যূনতম পরিমাণ","MOQ"),lang.digits(exactQuantityText(option.moq))+" "+pdpUnit(option.unit),"quick-candidate-moq")
                    PdpPanelRow(zText("স্টক","Available stock"),lang.digits(exactQuantityText(option.availableStock))+" "+pdpUnit(option.unit),"quick-candidate-stock")
                    option.bundleSize?.takeIf{it>1}?.let{PdpPanelRow(zText("প্রতি প্যাকে","Per pack"),lang.digits(exactQuantityText(it))+" "+pdpUnit(option.baseUnit),"quick-candidate-pack")}
                }
            }
            if(line==null)Text(zText("বর্তমান পরিমাণ ও আসল ভ্যারিয়েন্ট যাচাই করুন।","Verify actual option, quantity and current price."),color=MaterialTheme.colorScheme.error,fontSize=13.sp)
            OutlinedButton(onClick=vm::refreshCandidate,enabled=st.canEdit,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("quick-check-quantity")){
                Text(zText("বর্তমান পরিমাণ ও দাম যাচাই করুন","Check quantity and price"))}
            if(line!=null)quickLineCard(line,"quick-candidate-reviewed")
            st.error?.let{Text(quickError(it),color=MaterialTheme.colorScheme.error)}
        };return
    }
    PdpPanelFrame("design-042-quick-order",zText("পণ্যের কোড বা নাম দিয়ে দ্রুত অর্ডার","Find by SKU or name"),
        zText("অর্ডার পর্যালোচনা","Review order"),back,vm::openReview,enabled=st.ready,headerTitle=title){
        Text(zText("এটি কার্টের প্রস্তাব। কোনো অর্ডার বা টাকা এখন তৈরি হবে না।","Build a reviewed cart, not an order or payment."),fontSize=12.sp)
        if(pending!=null)PdpPanelCard{
            Text(zText("আগের কার্ট কার্যক্রম যাচাই করুন","Check original cart action"),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
            pending.lines.forEachIndexed{i,line->PdpPanelRow(line.expectedItem.wireText("productName").orEmpty(),qQuantity(line),"quick-pending-$i")}
            OutlinedButton(onClick=vm::recover,enabled=!st.working,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("quick-recover-receipt")){
                Text(zText("রসিদ যাচাই করুন","Check receipt"))}
            if(st.notFound)Button(onClick=vm::retry,enabled=!st.working,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("quick-retry-original")){
                Text(zText("একই অনুরোধ আবার পাঠান","Retry same request"))}
        }
        st.blockedProduct?.let{id->
            Text(zText("আগের একক পণ্যের কার্ট কার্যক্রম যাচাই করুন।","Resolve the original single-product cart action."))
            OutlinedButton(onClick={openPage("product-detail","productId="+android.net.Uri.encode(id))}){Text(zText("আগের পণ্য দেখুন","Open original listing"))}
        }
        if(st.journalError)OutlinedButton(onClick=vm::start,enabled=!st.working){Text(zText("আগের কার্যক্রম আবার যাচাই করুন","Retry original action check"))}
        if(st.loading||st.working)LinearProgressIndicator(Modifier.fillMaxWidth())
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            FilterChip(selected=st.mode=="sku",onClick={vm.mode("sku")},enabled=st.canEdit,label={Text(zText("পণ্যের কোড","Exact SKU"))},modifier=Modifier.testTag("quick-mode-sku"))
            FilterChip(selected=st.mode=="name",onClick={vm.mode("name")},enabled=st.canEdit,label={Text(zText("পণ্যের নাম","Product name"))},modifier=Modifier.testTag("quick-mode-name"))
        }
        OutlinedTextField(value=st.query,onValueChange=vm::query,singleLine=true,enabled=st.canEdit,
            label={Text(if(st.mode=="sku")zText("সঠিক পণ্যের কোড","Exact SKU")else zText("পণ্যের নাম","Search name"))},
            modifier=Modifier.fillMaxWidth().testTag("quick-search-input"))
        OutlinedTextField(value=lang.digits(st.initialQty),onValueChange=vm::initialQty,singleLine=true,enabled=st.canEdit,
            label={Text(zText("পরিমাণ (খালি রাখলে ন্যূনতম)","Quantity (default MOQ)"))},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),
            modifier=Modifier.fillMaxWidth().testTag("quick-search-quantity"))
        Button(onClick={vm.search()},enabled=st.canEdit&&st.query.isNotBlank(),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("quick-search")){
            Text(zText("পণ্য খুঁজুন","Find listing"))}
        OutlinedButton(onClick={openPage("barcode-scanner","")},enabled=st.canEdit,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("quick-barcode")){
            Text(zText("পণ্য দেখতে বারকোড স্ক্যান","Scan barcode to view product"))}
        st.error?.let{Text(quickError(it),color=MaterialTheme.colorScheme.error,modifier=Modifier.testTag("quick-error"))}
        st.skuLookup?.let{lookup->
            Text(zText("একই কোডের আসল তালিকা ও ভ্যারিয়েন্ট বেছে নিন।","Choose the exact listing and option matching this code."),fontWeight=FontWeight.Bold)
            lookup.options.forEach{option->
                PdpPanelCard{
                    Text(option.productName,fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
                    Text(option.supplierName+" · "+listOfNotNull(option.variantName,option.variantValue).joinToString(": "),fontSize=12.sp)
                    (option.variantSku?:option.productSku)?.let{Text("SKU "+it,fontSize=12.sp)}
                    OutlinedButton(onClick={vm.chooseSku(option)},enabled=st.canEdit,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)
                        .testTag("quick-select-"+option.productId+"-"+(option.variantId?:"listing"))){Text(zText("নির্বাচন করুন","Select exact listing"))}
                }
            }
        }
        st.names.forEach{product->
            PdpPanelCard{
                Row(Modifier.padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    product.thumbnailUrl?.let{raw->AsyncImage(model=productMediaUrl(raw,st.origin),contentDescription=product.name,contentScale=ContentScale.Fit,modifier=Modifier.size(56.dp))}
                    Text(product.name,modifier=Modifier.weight(1f),fontWeight=FontWeight.Bold)
                }
                OutlinedButton(onClick={vm.chooseName(product)},enabled=st.canEdit,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("quick-name-select-"+product.id)){
                    Text(zText("পণ্য নির্বাচন করুন","Choose product"))}
            }
        }
        if(st.page>1||st.hasMore)Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
            OutlinedButton(onClick={vm.search(st.page-1)},enabled=st.page>1&&st.canEdit,modifier=Modifier.weight(1f)){Text(zText("আগের পাতা","Previous"))}
            OutlinedButton(onClick={vm.search(st.page+1)},enabled=st.hasMore&&st.canEdit,modifier=Modifier.weight(1f)){Text(zText("আরও পণ্য","More"))}
        }
        if(st.rows.isNotEmpty()){
            Text(zText("দ্রুত অর্ডারের সারি","Draft lines")+" · "+lang.digits(st.rows.size.toString()),fontWeight=FontWeight.Bold,fontSize=16.sp)
            st.rows.forEachIndexed{i,row->
                quickLineCard(row.line,"quick-row-$i")
                if(row.needsReview)Text(zText("এই লাইন আবার যাচাই করুন।","Review this rejected line again.")+" "+row.rejectedReason.orEmpty(),color=MaterialTheme.colorScheme.error,fontSize=12.sp)
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={vm.edit(row)},enabled=st.canEdit,modifier=Modifier.weight(1f).heightIn(min=48.dp).testTag("quick-edit-$i")){
                        Text(zText("পরিমাণ/মূল্য যাচাই","Review quantity"))}
                    TextButton(onClick={vm.remove(row.key)},enabled=st.canEdit,modifier=Modifier.weight(1f).heightIn(min=48.dp).testTag("quick-remove-$i")){
                        Text(zText("লাইন সরান","Remove line"))}
                }
            }
            PdpPanelCard{PdpPanelRow(zText("পণ্যের মোট (আনুমানিক)","Goods subtotal (estimate)"),qTotal(st.rows.map{it.line}),"quick-draft-total")}
            Text(zText("ডেলিভারি ঠিকানা চেকআউটে নির্বাচন করুন।","Choose delivery address at checkout."),fontSize=12.sp)
        }
    }
}
