package com.zylod.wholesale.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.logistics.orderIdFromQuery
import com.zylod.wholesale.ui.orderdetail.parseBuyerId
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.pages.NativePageLink

data object ReorderPageMeta : NativePageMeta() {
    override val pageId="reorder"
    override val title="Repeat an order"
    override val category="Orders & Logistics"
    override val kind=NativePageKind.ORDERS
    override val endpoint: String?=null
    override val summary="Compare original items with current cart terms before adding."
    override val tabHint=""
    override val bullets=emptyList<String>()
    override val related=listOf(NativePageLink("orders","My orders"))
}

private fun Double?.num()=this?.takeIf { it.isFinite() }?.let(::exactQuantityText) ?: "Not recorded"
private fun Double?.bdt()=this?.takeIf { it.isFinite() }?.let { "৳"+exactQuantityText(it) } ?: "Not recorded"
private fun RepeatTerms.units(): String =
    if (bundleSize!=null && bundleSize>0 && !baseUnit.isNullOrBlank()) "bundle ("+bundleSize.num()+" "+baseUnit+")" else unit ?: "unit not recorded"
private val issues=mapOf(
    "original_pack_not_verified" to "Original purchase pack could not be verified.",
    "listing_unavailable" to "Original listing unavailable.",
    "supplier_changed" to "Supplier changed; no substitute will be added.",
    "sku_or_variant_changed" to "Original SKU or variant changed.",
    "purchase_pack_changed" to "Purchase unit or pack changed.",
    "unsupported_currency" to "Current currency is unsupported.",
    "duplicate_selected_sku" to "These lines share one SKU. Select one and enter the intended quantity.",
    "ambiguous_cart_line" to "An existing cart line cannot be identified.",
    "invalid_quantity" to "Enter a positive quantity up to 10,000 with at most two decimal places.",
    "below_current_moq" to "Below today's minimum order quantity.",
    "above_current_maximum" to "Combined quantity exceeds today's maximum.",
    "insufficient_current_stock" to "Not enough stock for the combined quantity.",
    "pricing_unavailable" to "Current price could not be verified.",
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReorderScreen(onBack: (() -> Unit)?, openPage: (String,String)->Unit, query: String) {
    val id=orderIdFromQuery(query).orEmpty()
    val owner=parseBuyerId(SessionManager.userJson()).orEmpty()
    val signedIn=!SessionManager.token().isNullOrBlank() && owner.isNotBlank()
    val app=LocalContext.current.applicationContext
    val vm: ReorderViewModel=viewModel(key="repeat:"+owner+":"+id) { ReorderViewModel(app,id,owner) }
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(id,owner,signedIn) { if(id.isNotBlank() && signedIn && state.original==null && state.receipt==null && !state.recoveryBlocked) vm.load() }
    Scaffold(topBar={ TopAppBar(title={ Text("Repeat an order") }, navigationIcon={
        if(onBack!=null) IconButton(onClick=onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack,"Back") }
    }) }) { inset ->
        LazyColumn(Modifier.fillMaxSize().padding(inset).testTag("repeat-order-scroll"),
            contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            item { Text("Review the current SKU, pack and price. This adds items to your cart; it does not place an order, reserve stock or collect payment.") }
            if (!signedIn || id.isBlank()) item {
                Button(onClick={ if(signedIn) openPage("orders","") else openPage("login","") }) { Text(if(signedIn) "Choose a previous order" else "Sign in as buyer") }
            }
            if (signedIn && id.isNotBlank()) {
                if(state.busy) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
                state.error?.let { e -> item { Text(e,color=MaterialTheme.colorScheme.error) } }
                val receipt=state.receipt
                if (receipt!=null) {
                    item { Text(if(state.replayed) "Previous cart addition confirmed" else "Reviewed items added to cart",
                        fontWeight=FontWeight.Bold,modifier=Modifier.testTag("repeat-receipt")) }
                    item { Text("This receipt records this addition, not the current cart total.") }
                    items(receipt.items,key={ "added-"+it.orderItemId }) { line ->
                        val title=state.original?.lines?.firstOrNull { it.orderItemId==line.orderItemId }?.historical?.name
                        Column { Text(title ?: "Recorded order line",fontWeight=FontWeight.Bold)
                            Text("Added: "+line.addedQuantity.num()+" · Cart quantity at confirmation: "+line.cartQuantity.num())
                            Text("Reviewed unit price: "+line.reviewedUnitPrice.bdt()) }
                    }
                    item { Button(onClick={openPage("cart","")}) { Text("View cart") } }
                } else {
                    if (state.pending!=null) item {
                        Column { Text("A previous confirmation is unresolved. Retry it before changing the selection.")
                            Button(onClick=vm::confirm,enabled=!state.busy,modifier=Modifier.testTag("repeat-retry-confirm")) { Text("Retry same confirmation") } }
                    }
                    if (state.recoveryBlocked) item { OutlinedButton(onClick={openPage("cart","")}) {Text("Check cart")} }
                    val initial=state.original
                    if(initial==null && !state.busy && state.pending==null && !state.recoveryBlocked) item { Button(onClick=vm::load) {Text("Retry")} }
                    if(initial!=null) {
                        item { Text("Order "+initial.orderNumber,fontWeight=FontWeight.Bold) }
                        if(initial.lines.size>initial.selectionLimit) item { Text("Select up to "+initial.selectionLimit+" lines. No lines were automatically selected.") }
                        val reviewed=state.review?.lines.orEmpty().associateBy { it.orderItemId }
                        items(initial.lines,key={it.orderItemId}) { original ->
                            val edit=state.draft[original.orderItemId]
                            val readonly=state.busy || state.pending!=null || state.recoveryBlocked
                            if(edit!=null) RepeatCard(original,reviewed[original.orderItemId],edit,readonly,vm)
                        }
                        val selected=state.selected()
                        if(state.pending==null && !state.recoveryBlocked) item {
                            Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                                if(selected==null) Text("Select 1 to "+initial.selectionLimit.coerceAtMost(50)+" lines with valid quantities.")
                                Button(onClick=vm::review,enabled=!state.busy && selected!=null,modifier=Modifier.fillMaxWidth().testTag("repeat-review")) {Text("Review current cart terms")}
                                state.review?.let { review ->
                                    if(selected!=null && review.matchesSelection(id,selected)) {
                                        Text("These are current merchandise prices at the combined cart quantity. Discounts and shipping are checked at checkout.")
                                        Button(onClick=vm::confirm,enabled=!state.busy,modifier=Modifier.fillMaxWidth().testTag("repeat-confirm")) {Text("Add reviewed items to cart")}
                                    } else Text("This selection cannot be confirmed. Check the affected lines.",color=MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable private fun RepeatCard(origin: RepeatLine, review: RepeatLine?, draft: RepeatDraft, readonly: Boolean, vm: ReorderViewModel) {
    val row=review?:origin
    OutlinedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment=Alignment.CenterVertically) {
                Checkbox(checked=draft.selected,onCheckedChange={vm.edit(origin.orderItemId,selected=it)},enabled=!readonly,
                    modifier=Modifier.testTag("repeat-select-"+origin.orderItemId))
                Text(origin.historical?.name?:row.current?.name?:"Recorded order line",fontWeight=FontWeight.Bold)
            }
            val old=origin.historical
            if(old==null) Text("Original purchase terms unavailable.") else {
                Text("Previous agreed terms",fontWeight=FontWeight.SemiBold)
                listOfNotNull(old.variant,old.variantSku?:old.productSku).joinToString(" · ").takeIf { it.isNotBlank() }?.let { Text(it) }
                Text(old.quantity.num()+" "+old.units()+" × "+old.unitPrice.bdt()+" · "+old.totalPrice.bdt())
            }
            val now=row.current
            if(now==null) Text("Current listing unavailable.") else {
                Text("Current listing",fontWeight=FontWeight.SemiBold)
                Text(listOfNotNull(now.name,now.variant,now.variantSku?:now.productSku).joinToString(" · "))
                Text("MOQ "+now.moq.num()+" "+now.units()+" · Stock "+now.availableStock.num()+now.maxOrderQty?.let {" · Maximum "+it.num()}.orEmpty())
            }
            OutlinedTextField(value=draft.quantity,onValueChange={ vm.edit(origin.orderItemId,quantity=it) },
                enabled=draft.selected && !readonly,singleLine=true,label={Text("Quantity to add ("+(now?.units()?:"unit unknown")+")")},
                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),modifier=Modifier.fillMaxWidth().testTag("repeat-qty-"+origin.orderItemId))
            if(draft.selected) row.issue?.let { Text(issues[it]?:"Current terms could not be verified.",color=MaterialTheme.colorScheme.error) }
            if(draft.selected && review!=null && review.issue==null) {
                Text("In cart: "+review.cartQuantity.num()+" · Combined: "+review.mergedQuantity.num())
                Text("Reviewed unit price: "+review.unitPrice.bdt(),fontWeight=FontWeight.SemiBold,modifier=Modifier.testTag("repeat-price-"+origin.orderItemId))
                Text("Previous cart line: "+review.previousCartLineTotal.bdt()+" · New cart line: "+review.mergedCartLineTotal.bdt())
                Text("Change in cart goods: "+review.cartGoodsDelta.bdt())
            }
        }
    }
}
