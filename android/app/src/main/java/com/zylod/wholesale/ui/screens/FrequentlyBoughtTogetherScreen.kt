package com.zylod.wholesale.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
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
import com.zylod.wholesale.ui.nav.RouteOwnership
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pdp.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import java.math.BigDecimal

data object FrequentlyBoughtTogetherPageMeta:NativePageMeta(){
    override val pageId="frequently-bought-together"
    override val title="একসঙ্গে কেনাকাটা"
    override val category="Shopping & Products"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Live listings from the same supplier or category, individually reviewed."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("cart","Cart"))
}

@Composable
private fun companionMoney(price:Double):String=LocalZylodLanguage.current.digits(pdpExactBdt(price))
@Composable
private fun companionUnit(line:PdpCartLine):String=pdpUnit(line.expectedItem.wireText("unit")?:"unit")
@Composable
private fun companionQuantity(line:PdpCartLine):String=
    LocalZylodLanguage.current.digits(exactQuantityText(line.quantity))+" "+companionUnit(line)
@Composable
private fun companionSubtotal(lines:List<PdpCartLine>):String{
    val sum=lines.fold(BigDecimal.ZERO){a,b->a+BigDecimal.valueOf(b.quantity)*BigDecimal.valueOf(b.expectedUnitPrice)}
    return LocalZylodLanguage.current.digits("৳"+sum.stripTrailingZeros().toPlainString())
}

@Composable
fun FrequentlyBoughtTogetherScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val anchor=RouteOwnership.queryParam(query,"productId").trim()
    val back={if(onBack!=null)onBack()else openPage("all-products","")}
    val title=zText("একসঙ্গে কেনা হয়","Buy together")
    val lang=LocalZylodLanguage.current
    if(anchor.isBlank()){
        PdpPanelFrame("design-037-no-listing",zText("একটি পণ্য নির্বাচন করুন","Choose a product"),
            zText("পণ্য দেখুন","Browse products"),back,onAction={openPage("all-products","")},headerTitle=title){
            Text(zText("সম্পর্কিত পণ্য দেখতে মূল পণ্যের বিস্তারিত পাতা থেকে আসুন।","Open a listing to see its real related products."))
        }
        return
    }
    val context=LocalContext.current
    val vm:CompanionCartViewModel=viewModel(key="companion-"+anchor){CompanionCartViewModel(context.applicationContext)}
    val st by vm.state.collectAsStateWithLifecycle()
    var choosing by rememberSaveable(anchor){mutableStateOf(false)}
    var selectedDraft by remember(anchor){mutableStateOf(setOf<String>())}
    LaunchedEffect(anchor){vm.load(anchor)}
    LaunchedEffect(st.needsLogin){if(st.needsLogin){vm.consumeLogin();openPage("login","")}}
    val selected=st.rows.filter{it.picked}
    val pending=st.pending
    val review=st.review
    val receipt=st.receipt
    if(receipt!=null){
        PdpPanelFrame("design-037-02-receipt",zText("কার্ট কার্যক্রমের রসিদ","Cart action receipt"),
            zText("কার্ট দেখুন","View cart"),{vm.load(anchor)},onAction={openPage("cart","")},headerTitle=title){
            val accepted=receipt.count{it.second.status!="rejected"}
            Text(zText("গৃহীত লাইন","Accepted lines")+": "+lang.digits(accepted.toString())+" / "+lang.digits(receipt.size.toString()),
                fontWeight=FontWeight.Bold,modifier=Modifier.testTag("companion-accepted-count"))
            if(st.historical)Text(zText("আগের রসিদ পাওয়া গেছে; পুনরায় কোনো পণ্য যোগ করা হয়নি।","Original receipt recovered; nothing was added again."))
            receipt.forEach{(line,result)->
                PdpPanelCard{
                    Text(line.expectedItem.wireText("productName").orEmpty(),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
                    PdpPanelRow(zText("অনুরোধ","Requested"),companionQuantity(line),"companion-receipt-qty-"+line.productId)
                    PdpPanelRow(zText("ফল","Result"),if(result.status=="rejected")zText("গৃহীত হয়নি","Rejected")
                        else if(result.status=="merged")zText("কার্টে আগের লাইনে যোগ হয়েছে","Merged into cart line")
                        else zText("কার্টে যোগ হয়েছে","Added to cart"),"companion-receipt-result-"+line.productId)
                    if(result.status=="rejected")Text(result.reason.orEmpty(),color=MaterialTheme.colorScheme.error,fontSize=12.sp,
                        modifier=Modifier.padding(bottom=8.dp))
                    else result.cartQuoteAtAdd?.lineTotal?.let{PdpPanelRow(zText("রসিদে পণ্যের মূল্য","Goods on recorded receipt"),companionMoney(it),"companion-receipt-total-"+line.productId)}
                }
            }
            Text(zText("রসিদটি আগের কার্যক্রমের তথ্য; এখনকার কার্ট ও মূল্য দেখতে কার্ট খুলুন।","This receipt records the action, not current cart price; open cart for current contents."),fontSize=12.sp)
            if(accepted<receipt.size)OutlinedButton(onClick={vm.load(anchor)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text(zText("ব্যর্থ লাইন আবার যাচাই করুন","Review rejected lines again"))}
        }
        return
    }
    if(review!=null && pending==null){
        PdpPanelFrame("design-037-02-review",zText("একসঙ্গে যোগের পর্যালোচনা","Review selected lines"),
            zText("কার্টে যোগ করুন","Add to cart"),vm::cancelReview,vm::submit,
            enabled=st.ready&&!st.working,headerTitle=title){
            Text(zText("প্রত্যেক পণ্যের স্টক ও মূল্যের আলাদা যাচাই হবে।","Each listing has separate stock and price verification."),fontSize=13.sp)
            review.forEach{line->
                PdpPanelCard{
                    Text(line.expectedItem.wireText("productName").orEmpty(),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
                    line.expectedItem.wireText("variantSku")?.let{PdpPanelRow("SKU",it,"companion-review-variant-"+line.productId)}
                    PdpPanelRow(zText("পরিমাণ","Quantity"),companionQuantity(line),"companion-review-quantity-"+line.productId)
                    PdpPanelRow(zText("প্রতি এককের মূল্য","Per unit"),companionMoney(line.expectedUnitPrice),"companion-review-price-"+line.productId)
                }
            }
            PdpPanelCard{
                PdpPanelRow(zText("নির্বাচিত লাইন","Selected lines"),lang.digits(review.size.toString()),"companion-review-count")
                PdpPanelRow(zText("পণ্যের মোট (আনুমানিক)","Goods subtotal (estimate)"),companionSubtotal(review),"companion-review-total")
            }
            Text(zText("কোনো লাইন ব্যর্থ হলে সফল লাইনগুলোর রসিদ আলাদা দেখাবে। পরিবহন অন্তর্ভুক্ত নয়।","Any rejected line will be reported separately from successful lines. Shipping is excluded."),fontSize=13.sp)
        }
        return
    }
    if(choosing){
        PdpPanelFrame("design-037-01-selection",zText("প্যাকেজের পণ্য নির্বাচন","Choose related listings"),
            zText("নির্বাচন করুন","Confirm selection"),{choosing=false},
            onAction={vm.select(selectedDraft);choosing=false},headerTitle=title){
            st.rows.forEach{row->
                val available=row.product!=null
                val picked=row.identity.id in selectedDraft
                Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,if(picked)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                    modifier=Modifier.fillMaxWidth().heightIn(min=56.dp).testTag("companion-select-"+row.identity.id)
                        .selectable(picked,enabled=available,role=Role.Checkbox,onClick={
                            selectedDraft=if(picked)selectedDraft-row.identity.id else selectedDraft+row.identity.id})){
                    Row(Modifier.padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                        Checkbox(picked,onCheckedChange=null,enabled=available)
                        Column(Modifier.weight(1f)){
                            Text(row.product?.name?:row.identity.name,fontWeight=FontWeight.Bold)
                            row.product?.let{p->Text(zText("ন্যূনতম পরিমাণ","MOQ")+": "+lang.digits(exactQuantityText(p.moq))+" "+pdpUnit(wholesaleOrderUnit(p.unit,p.bundleSize)),fontSize=12.sp)}
                            if(!available)Text(zText("বর্তমান তথ্য নেই","Current terms unavailable"),color=MaterialTheme.colorScheme.error,fontSize=12.sp)
                        }
                    }
                }
            }
        }
        return
    }
    PdpPanelFrame("design-037-companions",zText("দোকানের জন্য মিলিয়ে স্টক করুন","Stock related products"),
        zText("কার্টে যোগ করুন","Add to cart"),back,vm::review,enabled=st.ready,headerTitle=title){
        Text(zText("একই সরবরাহকারী বা ক্যাটাগরির আসল পণ্য। এটি বিশেষ অফার বা একসঙ্গে কেনার পরিসংখ্যান নয়।","Actual listings from the same supplier or category, not a promotion or purchase-statistics bundle."),fontSize=12.sp)
        if(pending!=null)PdpPanelCard{
            Text(zText("আগের কার্যক্রমের রসিদ যাচাই করুন","Check the original action"),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=12.dp))
            pending.lines.forEach{line->PdpPanelRow(line.expectedItem.wireText("productName").orEmpty(),companionQuantity(line),"companion-pending-"+line.productId)}
            OutlinedButton(onClick=vm::recover,enabled=!st.working,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("companion-recover")){
                Text(zText("রসিদ যাচাই করুন","Check receipt"))}
            if(st.notFound)Button(onClick=vm::retry,enabled=!st.working,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("companion-retry-original")){
                Text(zText("একই অনুরোধ আবার পাঠান","Retry the same action"))}
        }
        if(st.blockedBySingle){
            Text(zText("আগের একক পণ্যের কার্ট কার্যক্রম প্রথমে যাচাই করুন।","Resolve the original single-product cart action first."),color=MaterialTheme.colorScheme.error)
            st.singleProduct?.let{id->OutlinedButton(onClick={openPage("product-detail","productId="+android.net.Uri.encode(id))},
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("আগের পণ্য দেখুন","Open original listing"))}}
        }
        if(st.journalError)Text(zText("আগের কার্যক্রম যাচাই করা যায়নি।","Cannot verify the original action."),color=MaterialTheme.colorScheme.error)
        if(st.message!=null)Text(when(st.message){
            "not_found"->zText("আগের রসিদ নেই; একই অনুরোধ আবার পাঠাতে পারেন।","No original receipt; you may retry the same action.")
            "recover_first"->zText("রসিদ যাচাই না করে আবার যোগ করবেন না।","Check the original receipt before adding again.")
            "buyer_required"->zText("ক্রেতা অ্যাকাউন্ট প্রয়োজন।","A buyer account is required.")
            "review_changed"->zText("শর্ত বদলেছে; আবার পর্যালোচনা করুন।","Terms changed; review again.")
            else->zText("কার্ট কার্যক্রম যাচাই করা যায়নি; আবার দেখুন।","Could not verify the cart action; check again.")
        },color=MaterialTheme.colorScheme.error)
        if(st.loading)CircularProgressIndicator()
        if(st.failed||st.journalError){
            Text(zText("বর্তমান পণ্যের তথ্য যাচাই করা যায়নি।","Unable to verify current listings."))
            OutlinedButton(onClick={vm.load(anchor)},enabled=!st.working){Text(zText("আবার চেষ্টা করুন","Retry"))}
        }
        if(st.rows.size==1)Text(zText("এখন অন্য কোনো সম্পর্কিত পণ্য নেই।","No other live related listings are available yet."))
        if(st.rows.isNotEmpty())OutlinedButton(onClick={selectedDraft=selected.map{it.identity.id}.toSet();choosing=true},
            enabled=pending==null&&!st.loading&&!st.working,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("companion-open-selection")){
            Text(zText("পণ্য নির্বাচন করুন","Choose listings"))}
        st.rows.forEach{row->
            val p=row.product
            PdpPanelCard{
                Row(Modifier.fillMaxWidth().padding(vertical=10.dp),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically){
                    p?.galleryImages?.firstOrNull()?.let{raw->AsyncImage(model=productMediaUrl(raw,st.origin),contentDescription=p.name,
                        contentScale=ContentScale.Fit,modifier=Modifier.size(76.dp))}
                    Column(Modifier.weight(1f)){
                        Text(p?.name?:row.identity.name,fontWeight=FontWeight.Bold)
                        Text(when(row.identity.reason){
                            "Current listing"->zText("মূল পণ্য","Current listing")
                            "From this supplier"->zText("একই সরবরাহকারী","Same supplier")
                            else->zText("একই ক্যাটাগরি","Same category")
                        },fontSize=12.sp)
                        if(p==null)Text(zText("বর্তমান তথ্য নেই","Terms unavailable"),color=MaterialTheme.colorScheme.error,fontSize=12.sp)
                    }
                    Checkbox(row.picked,onCheckedChange={check->
                        val ids=selected.map{it.identity.id}.toSet()
                        vm.select(if(check)ids+row.identity.id else ids-row.identity.id)
                    },enabled=p!=null&&pending==null&&!st.loading&&!st.working,modifier=Modifier.testTag("companion-pick-"+row.identity.id))
                }
                if(p!=null&&row.picked){
                    val unit=pdpUnit(wholesaleOrderUnit(p.unit,p.bundleSize))
                    PdpPanelRow(zText("ন্যূনতম পরিমাণ","MOQ"),lang.digits(exactQuantityText(p.moq))+" "+unit,"companion-moq-"+p.id)
                    p.bundleSize?.takeIf{it>1}?.let{PdpPanelRow(zText("প্রতি প্যাকে","Per pack"),
                        lang.digits(exactQuantityText(it))+" "+pdpUnit(p.unit?:"unit"),"companion-pack-"+p.id)}
                    p.variants.forEach{variant->
                        val available=p.purchaseIssue(exactQuantityText(p.moq),variant.id)==null
                        Row(Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("companion-option-"+variant.id)
                            .selectable(row.variant==variant.id,enabled=available&&pending==null&&!st.working,role=Role.RadioButton,
                                onClick={vm.updateLine(p.id,variant=variant.id)}),verticalAlignment=Alignment.CenterVertically){
                            RadioButton(row.variant==variant.id,onClick=null,enabled=available)
                            Column(Modifier.weight(1f)){
                                Text(listOfNotNull(variant.variantName,variant.variantValue).joinToString(": "))
                                recordedSku(variant.skuWire)?.let{Text("SKU "+it,fontSize=11.sp)}
                                if(!available)Text(zText("স্টক বা ভ্যারিয়েন্ট উপলভ্য নয়","Option or stock unavailable"),fontSize=11.sp,color=MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                    OutlinedTextField(value=lang.digits(row.input),onValueChange={vm.updateLine(p.id,quantity=it)},
                        enabled=pending==null&&!st.working,singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),
                        modifier=Modifier.fillMaxWidth().testTag("companion-quantity-"+p.id),label={Text(zText("পরিমাণ","Quantity")+" ("+unit+")")})
                    row.line?.let{line->PdpPanelRow(zText("প্রতি এককের মূল্য","Price per unit"),companionMoney(line.expectedUnitPrice),"companion-price-"+p.id)}
                        ?:Text(zText("এই লাইনের প্রকৃত ভ্যারিয়েন্ট, পরিমাণ ও মূল্য যাচাই করুন।","Verify this line's exact option, quantity and price."),fontSize=12.sp,color=MaterialTheme.colorScheme.error)
                }
                Spacer(Modifier.height(8.dp))
            }
        }
        if(selected.isNotEmpty()&&selected.all{it.line!=null})PdpPanelRow(zText("পণ্যের মোট (আনুমানিক)","Goods subtotal (estimate)"),
            companionSubtotal(selected.mapNotNull{it.line}),"companion-draft-total")
    }
}
