package com.zylod.wholesale.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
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

data object BulkOrderFormPageMeta:NativePageMeta(){
    override val pageId="bulk-order-form"
    override val title="বাল্ক অর্ডার"
    override val category="Shopping & Products"
    override val kind=NativePageKind.CONTENT
    override val endpoint:String?=null
    override val summary="Review the actual wholesale listing, exact order quantity and current commercial terms."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("cart","Cart"))
}

@Composable
fun BulkOrderFormScreen(onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    val productKey=RouteOwnership.queryParam(query,"productId").trim()
    val initialVariant=RouteOwnership.queryParam(query,"variantId").ifBlank{null}
    val initialQuantity=RouteOwnership.queryParam(query,"quantity")
    val title=zText("বাল্ক অর্ডার","Bulk order")
    val back={if(onBack!=null)onBack()else openPage("cart","")}
    val lang=LocalZylodLanguage.current
    if(productKey.isBlank()){
        PdpPanelFrame("design-041-no-product",zText("পণ্য নির্বাচন করুন","Choose a listing"),
            zText("পণ্য খুঁজুন","Browse products"),back,onAction={openPage("all-products","")},headerTitle=title){
            Text(zText("পাইকারি অর্ডারের জন্য প্রথমে আসল পণ্য বেছে নিন।","Select an actual listing before creating a bulk cart action."))
        };return
    }
    val context=LocalContext.current
    val vm:ProductDetailViewModel=viewModel(key="bulk-order-"+productKey+"-"+initialVariant.orEmpty()){
        ProductDetailViewModel(context.applicationContext)}
    val st by vm.state.collectAsStateWithLifecycle()
    var applied by rememberSaveable(productKey,initialVariant,initialQuantity){mutableStateOf(false)}
    var picking by rememberSaveable(productKey){mutableStateOf(false)}
    var review by remember(productKey){mutableStateOf<PdpCartLine?>(null)}
    var notice by rememberSaveable(productKey){mutableStateOf<String?>(null)}
    LaunchedEffect(productKey,initialVariant){vm.load(productKey,initialVariant)}
    LaunchedEffect(st.purchaseReady,initialQuantity){
        if(st.purchaseReady&&!applied){applied=true;if(initialQuantity.isNotBlank())vm.setQuantityInput(initialQuantity)}
    }
    LaunchedEffect(st.toast){st.toast?.let{notice=it;vm.consumeToast()}}
    LaunchedEffect(st.cartNeedsLogin){if(st.cartNeedsLogin){vm.consumeCartNeedsLogin();openPage("login","")}}
    if(st.reviewChange!=null&&st.pendingCartAttempt==null&&!st.addingToCart){
        PdpChangedTermsPanel(st.reviewChange!!){review=null;vm.acknowledgeReviewChange()};return
    }
    val product=st.product
    if(product==null){
        PdpPanelFrame("design-041-loading",title,zText("আবার চেষ্টা করুন","Retry"),back,
            onAction={vm.load(productKey,initialVariant)},enabled=!st.loading,headerTitle=title){
            if(st.loading)CircularProgressIndicator()else Text(zText("পণ্যের বর্তমান তথ্য পাওয়া যায়নি।","Unable to verify the listing."))
        };return
    }
    val option=product.selectedVariant(st.selectedVariantId)
    val unit=pdpUnit(wholesaleOrderUnit(product.unit,product.bundleSize))
    val line=reviewedPdpLine(product,st.catalogWire,st.quantityInput,st.selectedVariantId)
    val ready=st.purchaseActionsReady&&!st.addingToCart&&line!=null
    fun link(page:String){
        val q="productId="+android.net.Uri.encode(product.id)+
            st.selectedVariantId?.let{"&variantId="+android.net.Uri.encode(it)}.orEmpty()+
            "&quantity="+android.net.Uri.encode(st.quantityInput)
        openPage(page,q)
    }
    if(picking){
        PdpVariantPanel(product,st.selectedVariantId,st.quantity,st.purchaseReady,
            onConfirm={vm.selectVariant(it);picking=false},onBack={picking=false});return
    }
    review?.let{frozen->
        val matches=ready&&line?.sameReview(frozen)==true
        PdpPanelFrame("design-041-02-bulk-review",zText("বাল্ক মূল্যের পর্যালোচনা","Review wholesale price"),
            zText("কার্টে যোগ করুন","Add to cart"),{review=null},onAction={
                if(matches){review=null;vm.addToCart()}
            },enabled=matches,headerTitle=title){
            PdpPanelCard{
                PdpPanelRow(zText("পণ্য","Product"),frozen.expectedItem.wireText("productName").orEmpty(),"bulk-order-review-product")
                frozen.expectedItem.wireText("variantSku")?.let{PdpPanelRow("SKU",it,"bulk-order-review-sku")}
                PdpPanelRow(zText("পরিমাণ","Quantity"),lang.digits(exactQuantityText(frozen.quantity))+" "+unit,"bulk-order-review-quantity")
                PdpPanelRow(zText("প্রতি এককের মূল্য","Price per unit"),lang.digits(pdpExactBdt(frozen.expectedUnitPrice)),"bulk-order-review-price")
                val subtotal=java.math.BigDecimal.valueOf(frozen.quantity)*java.math.BigDecimal.valueOf(frozen.expectedUnitPrice)
                PdpPanelRow(zText("পণ্যের মূল্য (আনুমানিক)","Goods subtotal (estimate)"),lang.digits("৳"+subtotal.stripTrailingZeros().toPlainString()),"bulk-order-review-total")
            }
            Text(zText("কার্টে একই পণ্য থাকলে সার্ভার বর্তমান মোট পরিমাণ ও স্তরের মূল্য হিসাব করবে। ডেলিভারি চেকআউটে।","Existing cart quantity can affect the merged tier price. The server validates it; shipping is quoted at checkout."),fontSize=13.sp)
            if(!matches)Text(zText("ক্রয়ের শর্ত বদলেছে। আবার দেখুন।","Buying terms changed; review again."),color=MaterialTheme.colorScheme.error)
        };return
    }
    PdpPanelFrame("design-041-bulk-order",zText("পাইকারি পরিমাণ উল্লেখ করুন","Enter wholesale quantity"),
        zText("কার্টে যোগ করুন","Add to cart"),back,onAction={if(ready)review=line},enabled=ready,headerTitle=title){
        PdpCartRecoveryBanner(st,vm::recoverCart,vm::retryOriginalCart,{vm.load(productKey,initialVariant)})
        st.pendingCompanionAnchor?.let{anchor->
            OutlinedButton(onClick={openPage(st.pendingCompanionRoute?:"frequently-bought-together",if(st.pendingCompanionRoute=="quick-order")"" else "productId="+android.net.Uri.encode(anchor))},
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("আগের একসঙ্গে কার্ট যোগ যাচাই করুন","Check original related-listing action"))}
        }
        st.cartReceiptId?.let{id->
            OutlinedButton(onClick={openPage("add-to-cart-confirmation","receiptId="+android.net.Uri.encode(id))},
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bulk-order-receipt")){Text(zText("কার্ট কার্যক্রমের রসিদ","Cart action receipt"))}
        }
        notice?.let{Text(if(it=="Added to cart")zText("কার্টে যোগ হয়েছে","Added to cart")else it,fontSize=13.sp)}
        if(!st.purchaseReady)OutlinedButton(onClick={vm.load(productKey,initialVariant)},enabled=!st.checkingListing){
            Text(zText("বর্তমান পণ্য যাচাই করুন","Verify current listing"))}
        PdpPanelCard{
            Row(Modifier.padding(vertical=10.dp),horizontalArrangement=Arrangement.spacedBy(10.dp)){
                product.galleryImages.firstOrNull()?.let{raw->AsyncImage(model=productMediaUrl(raw,st.serverUrl),
                    contentDescription=product.name,contentScale=ContentScale.Fit,modifier=Modifier.size(84.dp))}
                Column(Modifier.weight(1f)){
                    Text(product.name,fontWeight=FontWeight.Bold)
                    Text(unit)
                    OutlinedButton(onClick={link("product-detail")},modifier=Modifier.heightIn(min=48.dp)){Text(zText("পণ্য দেখুন","View listing"))}
                }
            }
        }
        PdpPanelCard{
            PdpPanelRow(zText("পণ্য","Product"),product.name,"bulk-order-product")
            PdpPanelRow(zText("ন্যূনতম পরিমাণ","MOQ"),lang.digits(exactQuantityText(product.moq))+" "+unit,"bulk-order-moq")
            product.bundleSize?.takeIf{it>1}?.let{PdpPanelRow(zText("প্রতি প্যাকে","Per pack"),lang.digits(exactQuantityText(it))+" "+pdpUnit(product.unit?:"unit"),"bulk-order-pack")}
            if(product.variants.isNotEmpty()){
                PdpPanelRow(zText("রঙ/মাপ/ধরন","Actual option"),option?.let{listOfNotNull(it.variantName,it.variantValue).joinToString(": ")}
                    ?:zText("ভ্যারিয়েন্ট বেছে নিন","Choose option"),"bulk-order-option")
                OutlinedButton(onClick={picking=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bulk-order-choose-option")){
                    Text(zText("আসল ভ্যারিয়েন্ট নির্বাচন করুন","Select exact option"))}
            }
        }
        PdpPanelCard{
            Text(zText("বাল্ক পরিমাণ","Bulk quantity"),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
            OutlinedTextField(value=lang.digits(st.quantityInput),onValueChange=vm::setQuantityInput,singleLine=true,
                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),label={Text(zText("পরিমাণ","Quantity")+" ("+unit+")")},
                isError=product.purchaseIssue(st.quantityInput,st.selectedVariantId)!=null,modifier=Modifier.fillMaxWidth().testTag("design-041-01-bulk-quantity"))
            if(line==null)Text(zText("সঠিক পরিমাণ, ভ্যারিয়েন্ট, ন্যূনতম অর্ডার ও স্টক যাচাই করুন।","Check exact quantity, option, MOQ and available stock."),fontSize=12.sp,color=MaterialTheme.colorScheme.error)
            else PdpPanelRow(zText("প্রতি এককের মূল্য","Per unit"),lang.digits(pdpExactBdt(line.expectedUnitPrice)),"bulk-order-current-price")
        }
        PdpPanelCard{
            PdpPanelRow(zText("ডেলিভারি এলাকা","Delivery area"),zText("চেকআউটে ঠিকানা নির্বাচন","Choose at checkout"),"bulk-order-address")
            Text(zText("এই কার্ট কার্যক্রমে ঠিকানা বা ডেলিভারি ফি নির্ধারিত হয় না।","This cart action does not reserve delivery or set an address."),fontSize=12.sp,modifier=Modifier.padding(bottom=8.dp))
        }
        OutlinedButton(onClick={openPage("quick-order","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bulk-order-quick")){
            Text(zText("দ্রুত অর্ডারে আরও পণ্য","More lines in quick order"))
        }
        PdpPanelCard{
            Text(zText("বিশেষ নির্দেশনা বা সরবরাহকারীর কোট","Special instructions or supplier quote"),fontWeight=FontWeight.Bold,modifier=Modifier.padding(top=8.dp))
            Text(zText("ভিন্ন পরিমাণ বা বিশেষ চাহিদা আলাদা অ-বাধ্যতামূলক কোটে পাঠান। এখন কোনো অর্ডার বা টাকা নয়।","Request a separate nonbinding quote for special needs. No order or payment now."),fontSize=12.sp)
            OutlinedButton(onClick={link("bulk-enquiry")},enabled=st.purchaseReady,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("bulk-order-special-quote")){
                Text(zText("সরবরাহকারীর বিশেষ কোট","Request supplier quote"))}
        }
    }
}
