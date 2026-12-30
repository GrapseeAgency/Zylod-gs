package com.zylod.wholesale.ui.cart

import android.net.Uri

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.zylod.wholesale.data.api.CartItemData
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.CheckoutSessionUser
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.checkout.CheckoutAttemptStore
import com.zylod.wholesale.ui.checkout.checkoutAttemptScope
import com.zylod.wholesale.ui.checkout.checkoutRowEligible
import com.zylod.wholesale.ui.checkout.checkoutGroupExactSubtotal
import com.zylod.wholesale.data.api.apiQty
import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.normalizedQuantityInput
import com.zylod.wholesale.data.api.wholesaleBundleLabel
import com.zylod.wholesale.data.api.wholesaleQuantityIssue
import com.zylod.wholesale.ui.wallet.formatBdt
import kotlinx.coroutines.launch

/**
 * Cart — port of src/components/pages/cart-page.tsx (spec §3.10): supplier
 * grouped sections, MOQ-aware steppers, tier-priced line totals, visual-only
 * real selected-row checkout CTA → native `checkout`, soft sign-in CTA
 * for the unauthenticated local cart. `onBack == null` renders as a TAB
 * destination (no back bar, no extra top padding).
 */
@Composable
fun CartScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    openAuth: () -> Unit,
) {
    val context = LocalContext.current
    val vm: CartViewModel = viewModel { CartViewModel(context.applicationContext) }
    val state by vm.items.collectAsStateWithLifecycle()
    val authed by vm.authed.collectAsStateWithLifecycle()
    val itemErrors by vm.itemErrors.collectAsStateWithLifecycle()
    val notice by vm.notice.collectAsStateWithLifecycle()
    val syncing by vm.syncing.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()

    LaunchedEffect(notice) {
        notice?.let { snackbar.showSnackbar(it); vm.consumeNotice() }
    }

    // t208: pull the authoritative server cart on EVERY entry to the screen.
    // The VM survives on the saved back stack, so cart mutations that happened
    // elsewhere (WebView add-to-cart, a completed checkout that emptied the
    // server cart, another device) never refreshed the list — ghost rows and
    // missing web-added lines until the process restarted.
    LaunchedEffect(Unit) { vm.refresh() }

    val items = state.items
    var deselected by rememberSaveable { mutableStateOf(arrayListOf<String>()) }
    val eligible = remember(items) { items.filter(::checkoutRowEligible) }
    val eligibleIds = remember(eligible) { eligible.mapTo(HashSet()) { it.id } }
    val selected = remember(eligible, deselected) { eligible.filter { it.id !in deselected } }
    val selectedIds = remember(selected) { selected.mapTo(HashSet()) { it.id } }
    LaunchedEffect(items.map { it.id }) {
        val current = items.mapTo(HashSet()) { it.id }
        deselected = ArrayList(deselected.filter { it in current })
    }
    fun choose(id: String, checked: Boolean) {
        deselected = ArrayList(if (checked) deselected.filterNot { it == id } else (deselected + id).distinct())
    }
    var recoverable by remember { mutableStateOf(false) }
    LaunchedEffect(authed, items) {
        val base = ServerConfig.cached(context)
        val user = SessionManager.userJson()?.let { runCatching { ApiClient.json.decodeFromString(CheckoutSessionUser.serializer(), it) }.getOrNull() }
        recoverable = if (authed && !base.isNullOrBlank() && !user?.id.isNullOrBlank())
            CheckoutAttemptStore(context.applicationContext).hasPending(checkoutAttemptScope(base, requireNotNull(user?.id))) else false
    }
    // t216: the supplier grouping ran on EVERY recomposition of the screen
    // (sync flag toggles, item errors, quantity updates) — recomputed once
    // per items change instead.
    val grouped = remember(items) { items.groupedBySupplier() }

    Column(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        CartHeader(onBack,if(authed) ({openPage("save-for-later","")}) else null)
        if (authed && recoverable) TextButton(onClick = { openPage("checkout", "recover=true") },
            modifier = Modifier.fillMaxWidth().testTag("cart-recover-checkout")) { Text("Recover previous checkout") }

        // t195 ACCOUNT WALL (web cart-page.tsx parity): an unauthenticated
        // visitor NEVER sees a working cart — stale SharedPreferences rows
        // from the old guest-add bug stay unreachable behind the sign-in
        // wall instead of rendering a live cart with a checkout button.
        if (!authed) {
            CartEmpty(
                unauthenticated = true,
                onSignIn = openAuth,
                onStartShopping = { openPage("home", "") },
            )
        } else if (items.isEmpty()) {
            CartEmpty(
                unauthenticated = false,
                onSignIn = openAuth,
                onStartShopping = { openPage("home", "") },
            )
        } else {
            Box(Modifier.weight(1f)) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize().testTag("cart-lines-scroll"),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    item(contentType = "meta") {
                        Text(
                            "${items.size} product${if (items.size != 1) "s" else ""}" +
                                if (syncing) " · syncing…" else "",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    item(key = "selection", contentType = "selection") {
                        Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(checked = eligible.isNotEmpty() && selected.size == eligible.size,
                                onCheckedChange = { checked -> deselected = if (checked) arrayListOf() else ArrayList(eligibleIds) },
                                enabled = eligible.isNotEmpty() && !syncing, modifier = Modifier.testTag("cart-select-all"))
                            Text("Select cart items (${selected.size} of ${items.size})", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                    grouped.forEach { (supplierKey, supplierItems) ->
                        item(key = "supplier-$supplierKey", contentType = "supplier-header") {
                            SupplierSectionHeader(supplierKey, supplierItems)
                        }
                        items(supplierItems, key = { it.id }, contentType = { "cart-item" }) { item ->
                            CartItemCard(
                                item = item,
                                selected = item.id in selectedIds,
                                selectable = item.id in eligibleIds && !syncing,
                                onSelected = { choose(item.id, it) },
                                error = itemErrors[item.id],
                                onChange = { delta -> vm.changeQuantity(item, delta) },
                                onSetQuantity = { raw -> vm.setQuantityInput(item, raw) },
                                onRemove = {
                                    vm.removeItem(item)
                                    scope.launch { snackbar.showSnackbar("Removed from cart") }
                                },
                                onOpenProduct = { cartProductLink(item.productId,item.variantId)?.let {openPage("product-detail",it)} },
                            )
                        }
                    }
                    item(contentType = "spacer") { Spacer(Modifier.height(4.dp)) }
                }

                SnackbarHost(
                    hostState = snackbar,
                    modifier = Modifier.align(Alignment.BottomCenter),
                )
            }

            CartSummaryCard(
                items = selected,
                availableCount = items.size,
                syncing = syncing,
                onCheckout = { openPage("checkout", "cartItemIds=" + Uri.encode(selected.joinToString(",") { it.id })) },
            )
        }
    }
}

@Composable
private fun CartHeader(onBack: (() -> Unit)?, onOpenSaved:(()->Unit)?) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 4.dp, vertical = 6.dp),
    ) {
        if (onBack != null) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Go back", tint = MaterialTheme.colorScheme.onSurface)
            }
        } else {
            Spacer(Modifier.width(8.dp))
        }
        Text(
            "Your Cart",
            fontSize = 18.sp,
            fontWeight = FontWeight.Black,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.weight(1f).padding(start = 8.dp),
        )
        if(onOpenSaved!=null)TextButton(onClick=onOpenSaved,modifier=Modifier.heightIn(min=44.dp).testTag("cart-open-saved")){Text("Saved items")}
    }
}

/** Supplier-grouped sections (cart/route.ts groups by supplier; §3.10 layout). */
private fun List<CartItemData>.groupedBySupplier(): List<Pair<String, List<CartItemData>>> {
    val grouped = LinkedHashMap<String, MutableList<CartItemData>>()
    for (item in this) {
        val key = item.supplierName.ifBlank { item.supplierId.ifBlank { "Other suppliers" } }
        grouped.getOrPut(key) { mutableListOf() }.add(item)
    }
    return grouped.entries.map { it.key to it.value.toList() }
}

@Composable
private fun SupplierSectionHeader(supplierName: String, supplierItems: List<CartItemData>) {
    val subtotal = supplierItems.sumOf { it.totalPrice }
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
        Icon(Icons.Outlined.ShoppingBag, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(14.dp))
        Spacer(Modifier.width(6.dp))
        Text(
            supplierName,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(
            formatBdt(subtotal),
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun CartItemCard(
    item: CartItemData,
    selected: Boolean,
    selectable: Boolean,
    onSelected: (Boolean) -> Unit,
    error: String?,
    onChange: (Int) -> Unit,
    onSetQuantity: (String) -> Unit,
    onRemove: () -> Unit,
    onOpenProduct: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(12.dp)) {
            Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = selected, onCheckedChange = onSelected, enabled = selectable,
                    modifier = Modifier.testTag("cart-select-" + item.id))
                Text(if (selectable) "Include in checkout" else "Awaiting available cart terms", fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Row(verticalAlignment = Alignment.Top) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    modifier = Modifier
                        .size(80.dp).testTag("cart-open-product-"+item.id)
                        .clickable(onClick = onOpenProduct),
                ) {
                    val url = resolveImageUrl(item.productImage)
                    if (url != null) {
                        AsyncImage(
                            model = ImageRequest.Builder(LocalContext.current)
                                .data(url)
                                .crossfade(200)
                                .build(),
                            contentDescription = item.productName,
                            contentScale = ContentScale.Fit, // t277-1d: product art never crops (web object-contain parity)
                            modifier = Modifier.fillMaxSize(),
                        )
                    } else {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                Icons.Outlined.ShoppingBag,
                                null,
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(24.dp),
                            )
                        }
                    }
                }
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        item.productName,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        lineHeight = 16.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.clickable(onClick = onOpenProduct),
                    )
                    if (item.pricingIssue != null) {
                        // t277: server could not price this line — show the
                        // honest problem, never a fabricated price.
                        Text(
                            item.pricingIssue,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.error,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    } else {
                        Text(
                            item.supplierName.ifBlank { "Supplier" } + " · MOQ " + exactQuantityText(item.moq) + " " + item.purchaseUnit,
                            fontSize = 10.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                        wholesaleBundleLabel(item.unit, item.bundleSize)?.let {
                            Text(it, fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp))
                        }
                        if (item.variantId != null) {
                            val option = com.zylod.wholesale.ui.checkout.checkoutVariantIdentity(item)
                            if (option != null) {
                                Text("${option.variantName}: ${option.variantValue}", fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp))
                                Text(option.sku?.let { "SKU $it" } ?: "No SKU assigned", fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 2.dp))
                            } else Text("Refresh actual option details before checkout", fontSize = 11.sp, color = MaterialTheme.colorScheme.error)
                        }
                        Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(top = 6.dp)) {
                            Text(
                                formatBdt(item.unitPrice),
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Black,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            Text(
                                " / " + item.purchaseUnit,
                                fontSize = 10.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 10.dp),
            ) {
                if (item.purchaseBasisAvailable && item.variantIdentityAvailable) QuantityStepper(
                    item = item,
                    onChange = onChange,
                    onSetQuantity = onSetQuantity,
                )
                Spacer(Modifier.weight(1f))
                Column(horizontalAlignment = Alignment.End) {
                    if (item.pricingIssue == null) {
                        Text(
                            formatBdt(item.totalPrice),
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Black,
                        )
                    }
                    Text(
                        exactQuantityText(item.quantity) + if (item.purchaseBasisAvailable) " " + item.purchaseUnit else " (unit unavailable)",
                        fontSize = 10.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            error?.let {
                Spacer(Modifier.height(6.dp))
                Text(it, fontSize = 11.sp, color = MaterialTheme.colorScheme.error)
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp),
            ) {
                RemoveButton(onRemove)
            }
        }
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun QuantityStepper(item: CartItemData, onChange: (Int) -> Unit, onSetQuantity: (String) -> Unit) {
    var editOpen by remember { mutableStateOf(false) }
    var raw by remember(item.quantity) { mutableStateOf(exactQuantityText(item.quantity)) }
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.border(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.6f), RoundedCornerShape(12.dp)).padding(4.dp)) {
        StepperIcon(Icons.Outlined.Remove, "Decrease quantity", enabled = item.quantity > item.moq) { onChange(-1) }
        Text(exactQuantityText(item.quantity), fontSize = 12.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 1,
            modifier = Modifier.widthIn(min = 44.dp).testTag("cart-quantity-edit-" + item.id).clickable(onClickLabel = "Edit exact quantity") {
                raw = exactQuantityText(item.quantity); editOpen = true
            }.padding(7.dp))
        StepperIcon(Icons.Outlined.Add, "Increase quantity", enabled = true) { onChange(1) }
    }
    if (editOpen) {
        val issue = wholesaleQuantityIssue(raw, item.moq, item.stockQuantity, item.maxOrderQty)
        AlertDialog(
            onDismissRequest = { editOpen = false },
            modifier = Modifier.semantics { testTagsAsResourceId = true },
            title = { Text("Edit quantity") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Minimum " + exactQuantityText(item.moq) + " " + item.purchaseUnit)
                    OutlinedTextField(value = raw, onValueChange = { raw = normalizedQuantityInput(it).take(32) }, singleLine = true,
                        isError = issue != null, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.fillMaxWidth().testTag("cart-quantity-input"))
                    if (issue != null) Text(issue, fontSize = 12.sp, color = MaterialTheme.colorScheme.error)
                }
            },
            confirmButton = { TextButton(onClick = { editOpen = false; onSetQuantity(raw) }, enabled = issue == null, modifier = Modifier.testTag("cart-quantity-apply")) { Text("Apply") } },
            dismissButton = { TextButton(onClick = { editOpen = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun StepperIcon(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    description: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(28.dp)
            .background(
                if (enabled) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.surfaceVariant,
                RoundedCornerShape(8.dp),
            )
            .clickable(enabled = enabled, onClick = onClick),
    ) {
        Icon(
            icon,
            description,
            tint = if (enabled) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.outline,
            modifier = Modifier.size(14.dp),
        )
    }
}

@Composable
private fun RemoveButton(onRemove: () -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .border(
                1.dp,
                MaterialTheme.colorScheme.error.copy(alpha = 0.3f),
                RoundedCornerShape(8.dp),
            )
            .clickable(onClick = onRemove)
            .padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Icon(Icons.Outlined.DeleteOutline, null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(13.dp))
        Spacer(Modifier.width(5.dp))
        Text(
            "Cancel",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.error,
        )
    }
}

@Composable
private fun CartSummaryCard(items: List<CartItemData>, availableCount: Int, syncing: Boolean, onCheckout: () -> Unit) {
    // t216: sum once per items change (was recomputed on every recomposition).
    val subtotal = remember(items) { checkoutGroupExactSubtotal(items)?.toDouble() ?: 0.0 }
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
            Text("${items.size} of $availableCount cart items selected", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (items.size > 50) Text("Choose up to 50 items for one checkout.", fontSize = 11.sp, color = MaterialTheme.colorScheme.error)
            HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.5f))
            Spacer(Modifier.height(10.dp))

            SummaryLine("Subtotal (${items.size} selected products)", formatBdt(subtotal))
            SummaryLine("Shipping", "Calculated at checkout")

            // t209: NO fake coupon entry — the previous card rendered a dead
            // OutlinedTextField (value=""; onValueChange={}; enabled=false)
            // that looked editable but could never accept text, and the web
            // cart page has no coupon UI at all (cart-page.tsx: zero coupon
            // hits — coupons live in checkout, checkout-page.tsx POSTs
            // /api/coupons/validate). An honest caption replaces the dead
            // control.
            Text(
                "Coupons can be applied at checkout",
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp, start = 4.dp),
            )

            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(top = 10.dp),
            ) {
                Column(Modifier.weight(1f)) {
                    Text("Total", fontSize = 10.sp, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(
                        formatBdt(subtotal),
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Black,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                Button(
                    onClick = onCheckout,
                    enabled = items.size in 1..50 && !syncing,
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                    ),
                    modifier = Modifier.height(48.dp).testTag("cart-checkout"),
                ) {
                    Icon(Icons.Outlined.Lock, null, modifier = Modifier.size(14.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Proceed to Checkout", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun SummaryLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 2.dp)) {
        Text(label, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        Text(value, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun CartEmpty(unauthenticated: Boolean, onSignIn: () -> Unit, onStartShopping: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 32.dp),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(80.dp)
                .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(50)),
        ) {
            Icon(
                Icons.Outlined.ShoppingBag,
                null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(36.dp),
            )
        }
        Text("Your cart is empty", fontSize = 16.sp, fontWeight = FontWeight.Black, modifier = Modifier.padding(top = 16.dp))
        Text(
            "Browse wholesale deals and add products to get started.",
            fontSize = 12.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 4.dp),
        )
        Button(
            onClick = onStartShopping,
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
            ),
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 24.dp)
                .height(48.dp),
        ) {
            Text("Start Shopping", fontSize = 13.sp, fontWeight = FontWeight.Bold)
        }
        if (unauthenticated) {
            TextButton(onClick = onSignIn, modifier = Modifier.padding(top = 8.dp)) {
                Text("Sign in to sync your cart", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

private fun resolveImageUrl(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    if (raw.startsWith("http")) return raw
    val server = com.zylod.wholesale.data.api.ServerConfig.cached(
        com.zylod.wholesale.ZylodApp.instance,
    ) ?: return null
    return server.trimEnd('/') + raw
}

// t277-1d: the private copy used the device-default locale (Bengali digits on
// bn devices, diverging from checkout/wallet) — the shared Locale.US-pinned
// formatter in ui/wallet/WalletFormat.kt is now imported above.
// Kotlin registry entry for the SPA pageId "cart" (the Cart tab root).
// Appended by t233 without touching the screen above.

/**
 * t233 page metadata — the cart tab stays a tab-like native destination.
 */
data object CartPageMeta : com.zylod.wholesale.ui.pages.NativePageMeta() {
    override val pageId = "cart"
    override val title = "Cart"
    override val category = "Cart & Checkout"
    override val kind = com.zylod.wholesale.ui.pages.NativePageKind.CONTENT
    override val endpoint: String? = null // CartScreen owns its own CartApi pipeline
    override val summary =
        "The native cart tab: session-synced lines, quantity edits, buyer/supplier grouping " +
            "and the checkout entry — untouched by t233, registered here for the page registry."
    override val tabHint = "cart"
}
