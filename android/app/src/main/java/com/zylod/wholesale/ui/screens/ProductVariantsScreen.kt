package com.zylod.wholesale.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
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

data object ProductVariantsPageMeta : NativePageMeta() {
    override val pageId = "product-variants"
    override val title = "পণ্যের ধরন"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint: String? = null
    override val summary = "Select an actual product variant and review the exact wholesale purchase."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("cart", "Cart"))
}

private enum class VariantStep { Main, Selection, Review }

@Composable
fun ProductVariantsScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    val productKey = RouteOwnership.queryParam(query,"productId").trim()
    val initial = RouteOwnership.queryParam(query,"variantId").trim().ifBlank { null }
    val goBack = { if(onBack!=null)onBack() else openPage("all-products","") }
    if(productKey.isBlank()){
        PdpPanelFrame("design-038-no-product",zText("পণ্য নির্বাচন করুন","Select a product"),
            zText("পণ্য দেখুন","Browse products"),goBack,onAction={openPage("all-products","")},headerTitle=zText("পণ্যের ধরন","Product variants")){
            Text(zText("পণ্যের ধরন দেখতে প্রথমে একটি নির্দিষ্ট পণ্য বেছে নিন।","Choose a specific listing to view its options."))
        }
        return
    }
    val context=LocalContext.current
    val vm:ProductDetailViewModel=viewModel(key="variants-$productKey-${initial.orEmpty()}"){ProductDetailViewModel(context.applicationContext)}
    val st by vm.state.collectAsStateWithLifecycle()
    val lang=LocalZylodLanguage.current
    var step by rememberSaveable(productKey){mutableStateOf(VariantStep.Main)}
    var draft by rememberSaveable(productKey){mutableStateOf<String?>(null)}
    var review by remember(productKey){mutableStateOf<PdpCartLine?>(null)}
    var notice by rememberSaveable(productKey){mutableStateOf<String?>(null)}
    LaunchedEffect(productKey,initial){vm.load(productKey,initial)}
    LaunchedEffect(st.cartNeedsLogin){if(st.cartNeedsLogin){vm.consumeCartNeedsLogin();openPage("login","")}}
    LaunchedEffect(st.toast){st.toast?.let{notice=it;vm.consumeToast()}}
    LaunchedEffect(st.justAdded){if(st.justAdded){review=null;step=VariantStep.Main}}
    if(st.reviewChange!=null && !st.addingToCart && st.pendingCartAttempt==null){
        PdpChangedTermsPanel(st.reviewChange!!){vm.acknowledgeReviewChange();review=null;step=VariantStep.Main}
        return
    }
    val product=st.product
    if(product==null){
        PdpPanelFrame("design-038-loading",zText("পণ্যের ধরন","Product variants"),
            if(st.loading)zText("অপেক্ষা করুন","Please wait") else zText("আবার চেষ্টা করুন","Retry"),goBack,
            {vm.load(productKey,initial)},enabled=!st.loading,headerTitle=zText("পণ্যের ধরন","Product variants")){
            if(st.loading)CircularProgressIndicator() else Text(zText("পণ্যের তথ্য যাচাই করা যায়নি।","Cannot verify the listing."))
        }
        return
    }
    val unit=pdpUnit(wholesaleOrderUnit(product.unit,product.bundleSize))
    val currentLine=reviewedPdpLine(product,st.catalogWire,st.quantityInput,st.selectedVariantId)
    val selected=product.selectedVariant(st.selectedVariantId)
    val correct=st.purchaseActionsReady && currentLine!=null && !st.addingToCart
    val draftRow=product.selectedVariant(draft)
    val draftEligible=st.purchaseReady && draftRow!=null && product.purchaseIssue(exactQuantityText(product.moq),draftRow.id)==null
    val backStep:()->Unit={ if(step==VariantStep.Main) goBack() else {step=VariantStep.Main;review=null} }
    val isOutOfStock=product.variants.isNotEmpty() && ((initial!=null&&selected==null) ||
        (selected!=null&&product.purchaseStock(selected.id)<product.moq))
    val purchaseIssue=product.purchaseIssue(st.quantityInput,st.selectedVariantId)

    if(step==VariantStep.Selection){
        PdpPanelFrame("design-038-01-options",zText("রঙ ও মাপের তালিকা","Available options"),
            zText("নির্বাচন করুন","Confirm selection"),backStep,
            onAction={vm.selectVariant(draftRow?.id);step=VariantStep.Main},enabled=draftEligible,headerTitle=zText("পণ্যের ধরন","Product variants")){
            product.variants.forEach{option->
                val available=st.purchaseReady && product.purchaseIssue(exactQuantityText(product.moq),option.id)==null
                Surface(shape=RoundedCornerShape(12.dp),border=BorderStroke(1.dp,if(draft==option.id)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                    modifier=Modifier.fillMaxWidth().heightIn(min=56.dp).testTag("variants-option-"+option.id)
                        .selectable(selected=draft==option.id,enabled=available,role=Role.RadioButton,onClick={draft=option.id})){
                    Row(Modifier.padding(12.dp),verticalAlignment=Alignment.CenterVertically){
                        RadioButton(selected=draft==option.id,onClick=null,enabled=available)
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)){
                            Text(listOfNotNull(option.variantName,option.variantValue).joinToString(": ").ifBlank{zText("তথ্য নেই","No details")},fontWeight=FontWeight.Bold)
                            recordedSku(option.skuWire)?.let{Text("SKU "+it,fontSize=12.sp)}
                            Text(zText("স্টক","Stock")+": "+lang.digits(exactQuantityText(product.purchaseStock(option.id)))+" "+unit,fontSize=12.sp)
                            if(!available)Text(zText("বর্তমানে কেনা যাবে না","Not currently purchasable"),color=MaterialTheme.colorScheme.error,fontSize=12.sp)
                        }
                    }
                }
            }
            if(product.variants.isEmpty())Text(zText("আলাদা কোনো ভ্যারিয়েন্ট নেই।","No separate options are recorded."))
        }
        return
    }
    if(step==VariantStep.Review){
        val frozen=review
        val same=frozen!=null && currentLine?.sameReview(frozen)==true && correct
        PdpPanelFrame("design-038-03-review",zText("নির্বাচিত ভ্যারিয়েন্ট যাচাই","Review selected option"),
            zText("কার্টে যোগ করুন","Add to cart"),backStep,onAction={
                if(same){vm.addToCart();review=null;step=VariantStep.Main}
            },enabled=same,headerTitle=zText("পণ্যের ধরন","Product variants")){
            if(frozen==null || !same)Text(zText("বর্তমান তথ্য আবার যাচাই করুন। কোনো পণ্য যোগ করা হয়নি।","Review current terms again; nothing was added."),color=MaterialTheme.colorScheme.error)
            PdpPanelCard{
                PdpPanelRow(zText("পণ্য","Product"),product.name,"variants-review-product")
                PdpPanelRow(zText("ভ্যারিয়েন্ট","Option"),selected?.let{listOfNotNull(it.variantName,it.variantValue).joinToString(": ")}
                    ?:zText("আলাদা ভ্যারিয়েন্ট নেই","No separate option"),"variants-review-option")
                PdpPanelRow(zText("পরিমাণ","Quantity"),frozen?.quantity?.let{lang.digits(exactQuantityText(it))+" "+unit}?: "—","variants-review-quantity")
                PdpPanelRow(zText("প্রতি এককের মূল্য","Price per order unit"),frozen?.expectedUnitPrice?.let{lang.digits(pdpExactBdt(it))}?: "—","variants-review-price")
                val goods=frozen?.let{java.math.BigDecimal.valueOf(it.expectedUnitPrice).multiply(java.math.BigDecimal.valueOf(it.quantity)).stripTrailingZeros().toPlainString()}
                PdpPanelRow(zText("পণ্যের মূল্য (আনুমানিক)","Goods subtotal (estimate)"),goods?.let{lang.digits("৳"+it)}?: "—","variants-review-subtotal")
            }
            Text(zText("সার্ভার বর্তমান স্টক ও মূল্য যাচাই করবে। পরিবহন এখানে যোগ হয়নি।","The server verifies current stock and price. Shipping is not included."),fontSize=13.sp)
        }
        return
    }
    PdpPanelFrame("design-038-variants",zText("রঙ, মাপ ও পরিমাণ বাছুন","Choose option and quantity"),
        zText("কার্টে যোগ করুন","Add to cart"),goBack,onAction={
            if(correct){review=currentLine;step=VariantStep.Review}
        },enabled=correct,headerTitle=zText("পণ্যের ধরন","Product variants")){
        PdpCartRecoveryBanner(st,vm::recoverCart,vm::retryOriginalCart,{vm.load(productKey,initial)})
        st.cartReceiptId?.let{id->
            OutlinedButton(onClick={openPage("add-to-cart-confirmation","receiptId="+android.net.Uri.encode(id))},
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("variants-cart-receipt")){
                Text(zText("কার্ট কার্যক্রমের রসিদ দেখুন","View cart action receipt"))
            }
        }
        st.pendingCompanionAnchor?.let{anchor->
            OutlinedButton(onClick={openPage(st.pendingCompanionRoute?:"frequently-bought-together",if(st.pendingCompanionRoute=="quick-order")"" else "productId="+android.net.Uri.encode(anchor))},
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text(zText("আগের একসঙ্গে কার্ট যোগের রসিদ যাচাই করুন","Check the original related-listing cart receipt"))
            }
        }
        if(st.staleListing || st.checkingListing){
            Text(zText("বর্তমান পণ্যের তথ্য যাচাই করুন।","Verify the current listing."))
            OutlinedButton(onClick={vm.load(productKey,initial)},enabled=!st.checkingListing){Text(zText("আবার চেষ্টা করুন","Retry"))}
        }
        notice?.let{
            val message=when(it){
                "Added to cart"->zText("কার্টে যোগ হয়েছে","Added to cart")
                "Recovered the original cart action. Nothing added again."->zText("আগের কার্ট কার্যক্রমের রসিদ পাওয়া গেছে। আবার যোগ করা হয়নি।",it)
                "Cart addition recorded. Open your cart to refresh the current quantity."->zText("কার্টে যোগের রসিদ পাওয়া গেছে। বর্তমান পরিমাণ দেখতে কার্ট খুলুন।",it)
                "Sign in to add products to your cart"->zText("কার্টে যোগ করতে লগইন করুন।",it)
                else->it
            }
            Text(message,fontSize=13.sp,modifier=Modifier.testTag("variants-notice"))
        }
        if(st.justAdded || notice in setOf("Added to cart","Recovered the original cart action. Nothing added again.","Cart addition recorded. Open your cart to refresh the current quantity."))
            OutlinedButton(onClick={openPage("cart","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("variants-open-cart")){Text(zText("কার্ট দেখুন","View cart"))}
        val image=product.galleryImages.firstOrNull()?.let{productMediaUrl(it,st.serverUrl)}
        if(image!=null)AsyncImage(model=image,contentDescription=product.name,contentScale=ContentScale.Fit,modifier=Modifier.fillMaxWidth().aspectRatio(2f))
        Text(product.name,fontWeight=FontWeight.Bold,fontSize=16.sp)
        if(product.variants.isNotEmpty())PdpPanelCard{
            PdpPanelRow(zText("ভ্যারিয়েন্ট","Option"),selected?.let{listOfNotNull(it.variantName,it.variantValue).joinToString(": ")}
                ?:zText("নির্বাচন করুন","Choose an option"),"variants-selected")
            OutlinedButton(onClick={draft=st.selectedVariantId;step=VariantStep.Selection},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("variants-choose")){
                Text(zText("রঙ ও মাপের তালিকা","Available options"))}
        }
        if(isOutOfStock)PdpPanelCard{
            Text(zText("নির্বাচিত ভ্যারিয়েন্ট উপলভ্য নয়","Selected option is unavailable"),color=MaterialTheme.colorScheme.error,fontWeight=FontWeight.Bold,
                modifier=Modifier.testTag("design-038-02-unavailable"))
            Button(onClick={draft=null;step=VariantStep.Selection},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text(zText("অন্য ভ্যারিয়েন্ট বাছুন","Choose another option"))}
        }
        PdpPanelCard{
            val pack=product.bundleSize?.takeIf{it.isFinite()&&it>1}
            PdpPanelRow(zText("প্যাক","Pack"),pack?.let{lang.digits(exactQuantityText(it))+" "+pdpUnit(product.unit?:"unit")} ?: unit,"variants-pack")
            PdpPanelRow(zText("ন্যূনতম পরিমাণ","MOQ"),lang.digits(exactQuantityText(product.moq))+" "+unit,"variants-moq")
            PdpPanelRow(zText("স্টক","Stock"),if(product.variants.isEmpty()||selected!=null)lang.digits(exactQuantityText(product.purchaseStock(selected?.id)))+" "+unit else "—","variants-stock")
        }
        PdpPanelCard{
            Text(zText("পরিমাণ","Quantity"),fontWeight=FontWeight.Bold)
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp),verticalAlignment=Alignment.CenterVertically){
                OutlinedButton(onClick={vm.adjustQuantity(-1)},modifier=Modifier.heightIn(min=48.dp).testTag("variants-minus")){Text("−")}
                OutlinedTextField(value=lang.digits(st.quantityInput),onValueChange=vm::setQuantityInput,singleLine=true,
                    keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),modifier=Modifier.weight(1f).testTag("variants-quantity"),
                    label={Text(unit)})
                OutlinedButton(onClick={vm.adjustQuantity(1)},modifier=Modifier.heightIn(min=48.dp).testTag("variants-plus")){Text("+")}
            }
            if(purchaseIssue!=null)Text(zText("পরিমাণ, স্টক ও নির্বাচিত ভ্যারিয়েন্ট যাচাই করুন।","Check quantity, stock, and selected option."),color=MaterialTheme.colorScheme.error,fontSize=13.sp)
            currentLine?.let{PdpPanelRow(zText("প্রতি এককের মূল্য","Price per order unit"),lang.digits(pdpExactBdt(it.expectedUnitPrice)),"variants-current-price")}
        }
    }
}
