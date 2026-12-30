package com.zylod.wholesale.ui.pdp

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color as BitmapColor
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.ShoppingCart
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.TabRowDefaults.tabIndicatorOffset
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.zylod.wholesale.data.api.PriceTierDto
import com.zylod.wholesale.data.api.ProductDetailDto
import com.zylod.wholesale.data.api.ProductQaItemDto
import com.zylod.wholesale.data.api.ReviewDto
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.apiQty
import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.purchaseIssue
import com.zylod.wholesale.data.api.purchaseStock
import com.zylod.wholesale.data.api.purchaseStep
import com.zylod.wholesale.data.api.selectedVariant
import com.zylod.wholesale.data.api.recordedSku
import com.zylod.wholesale.data.api.validRecordedVariantIdentity
import com.zylod.wholesale.data.api.wholesaleBundleLabel
import com.zylod.wholesale.data.api.wholesaleOrderUnit
import com.zylod.wholesale.data.api.wholesaleQuantityCap
import com.zylod.wholesale.ui.components.InfoTile
import com.zylod.wholesale.ui.components.StarRow
import com.zylod.wholesale.ui.theme.LocalZylodExtra
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import com.zylod.wholesale.ui.wallet.formatBdt
import java.text.NumberFormat
import java.util.Locale

/**
 * Product detail — faithful Compose port of src/components/mobile/
 * mobile-product-detail-page.tsx (the frozen port basis, spec §3.9) with the
 * desktop page's sticky buy bar (product-detail-page.tsx:1628-1668), the
 * Android system share sheet (documented native deviation from the web's
 * constructed social-URL dialog) and the QR dialog (qrcode.react → zxing).
 * Cart / wishlist actions run through [ProductDetailViewModel]; MOQ + stock
 * validation lives there and surfaces through toasts. Buy Now places NO
 * inline order — the VM validates and the screen routes to the WebView
 * buy-now flow (auth + shipping address enforced, t190 server contract).
 *
 * t214 GUEST WALL: every login-gated action (add-to-cart, buy-now, wishlist,
 * Q&A) routes the guest to the NATIVE login screen — the web forced-login
 * parity (guest add-to-cart / buy-now → ?page=login / "Sign in required",
 * verified t212). The former snackbar-only nudges made the taps look like
 * silent no-ops.
 */
@Composable
fun ProductDetailScreen(
    productId: String,
    onBack: () -> Unit,
    openPage: (pageId: String, query: String) -> Unit,
    initialVariantId: String? = null,
) {
    val context = LocalContext.current
    val vm: ProductDetailViewModel = viewModel(key = "pdp-$productId-${initialVariantId.orEmpty()}") {
        ProductDetailViewModel(context.applicationContext)
    }
    val state by vm.state.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    var showQr by remember { mutableStateOf(false) }
    var shareRequested by remember { mutableStateOf(false) }
    var panel by rememberSaveable(productId) { mutableStateOf<PdpReferencePanel?>(null) }
    var imageIndex by rememberSaveable(productId) { mutableIntStateOf(0) }

    LaunchedEffect(productId, initialVariantId) { vm.load(productId, initialVariantId) }

    // VM toasts: MOQ / stock / cart-sync / order messages (web sonner parity).
    LaunchedEffect(state.toast) {
        state.toast?.let { snackbar.showSnackbar(it); vm.consumeToast() }
    }
    // t214: guest wall = a ROUTE, not a toast. The web wishlist heart forces
    // ?page=login for guests; RouteOwnership maps "login" to the native auth
    // route. Back out of login returns to the PDP — no dead end.
    LaunchedEffect(state.wishlistNeedsLogin) {
        if (state.wishlistNeedsLogin) {
            vm.consumeWishlistNeedsLogin()
            openPage("login", "")
        }
    }
    // t201/t214 GUEST MONEY WALL: add-to-cart AND buy-now taps from a guest
    // land HERE — the screen routes to the NATIVE login screen, mirroring the
    // web's forced ?page=login (t212 E2E evidence). The former snackbar-only
    // nudge left Buy Now looking like a silent no-op. The VM's pending toast
    // ("Sign in required — You need a buyer account to place an order." /
    // cart variant) resurfaces as context if the user backs out of login.
    LaunchedEffect(state.cartNeedsLogin) {
        if (state.cartNeedsLogin) {
            vm.consumeCartNeedsLogin()
            openPage("login", "")
        }
    }
    // t209/t214: asking a question requires a session — guests route to the
    // native login screen (same wall as cart/buy/wishlist; the POST would
    // 401 anyway).
    LaunchedEffect(state.qaNeedsLogin) {
        if (state.qaNeedsLogin) {
            vm.consumeQaNeedsLogin()
            openPage("login", "")
        }
    }
    // t190: Buy Now places NO inline order — the one-click createDirect COD
    // order is gone (the server now REQUIRES a buyer-owned shippingAddressId
    // on /api/orders/create-direct and 400s without it). [ProductDetailViewModel.buyNow]
    // validates (guest wall / stock / MOQ) and raises buyNowRequested; the
    // request is consumed BEFORE navigating so Back into the PDP can never
    // re-fire it. pageId "buy-now" is not in the native ownership set, so
    // RouteOwnership.resolve sends it to Destination.Web → WebScreen renders
    // the SPA buy-now page, which enforces the buyer session, a real shipping
    // address and payment. Query contract = web handleBuyNow
    // (product-detail-page.tsx:627): productId + exact quantity + variantId — values are passed
    // RAW (SupplierCard convention); WebScreen.encodeQueryValues does the
    // wire encoding.
    //
    // SESSION BRIDGE (verified, reused — nothing new built): the buy-now page
    // inherits the native login through the existing seed path —
    // NativeWebViewPool.checkOut() builds WebAuthSeeder.buildScript() (the
    // b2b-auth-storage zustand-persist seed carrying the native token +
    // profile) and installs it document-start before the SPA boots;
    // WebScreen.navigateShell() re-seeds before full deep-link fallbacks and
    // the pool destroys (never re-seeds in place) shells whose token rotated.
    // If a session ever does lapse in the WebView, the buy-now page shows its
    // own honest Sign In, whose openPage("login") resolves to the NATIVE
    // login route via RouteOwnership.
    LaunchedEffect(state.buyNowRequested) {
        if (!state.buyNowRequested) return@LaunchedEffect
        val query = state.buyNowQuery
        vm.consumeBuyNowRequested()
        if (!query.isNullOrBlank()) openPage("buy-now", query)
    }
    // Share → Android system share sheet.
    LaunchedEffect(shareRequested) {
        if (!shareRequested) return@LaunchedEffect
        shareRequested = false
        val product = state.product ?: return@LaunchedEffect
        val url = productUrl(product.id, state.serverUrl, context)
        // The public URL identifies the listing, not this selected tier/option.
        val text = productShareText(product.name, url)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
        context.startActivity(Intent.createChooser(send, "Share product"))
    }

    val listState = rememberLazyListState()
    val product = state.product
    val currentPanel = panel
    if(state.reviewChange!=null && state.pendingCartAttempt==null && !state.addingToCart){
        PdpChangedTermsPanel(state.reviewChange!!,onAcknowledge={vm.acknowledgeReviewChange();panel=null})
        return
    }
    if (product != null && currentPanel != null) {
        when (currentPanel) {
            PdpReferencePanel.Images -> PdpImagePanel(product,state.serverUrl,imageIndex,onBack={panel=null})
            PdpReferencePanel.Variants -> PdpVariantPanel(product,state.selectedVariantId,state.quantity,state.purchaseReady,
                onConfirm={vm.selectVariant(it);panel=null},onBack={panel=null})
            PdpReferencePanel.Supplier -> PdpSupplierPanel(product,state.purchaseReady,onBack={panel=null},
                onStore={ product.supplier?.id?.takeIf(String::isNotBlank)?.let { id -> openPage("supplier-profile","supplierId="+android.net.Uri.encode(id)) } },
                onChat={
                    if(!state.authed) openPage("login","") else product.supplier?.userId?.takeIf(String::isNotBlank)?.let { id ->
                        openPage("chat-detail","supplierUserId="+android.net.Uri.encode(id))
                    }
                })
        }
        return
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) {
        Column(Modifier.fillMaxSize()) {
            PdpTopBar(
                onBack = onBack,
                onShare = { shareRequested = true },
                onQr = { showQr = true },
                onMedia = product?.let { p -> { openPage("quick-view","productId="+android.net.Uri.encode(p.id)) } },
            )

            PdpCartRecoveryBanner(state,onRecover=vm::recoverCart,onRetry=vm::retryOriginalCart,
                onRefresh={vm.load(productId,initialVariantId)})
            state.cartReceiptId?.let{id->
                OutlinedButton(onClick={openPage("add-to-cart-confirmation","receiptId="+android.net.Uri.encode(id))},
                    modifier=Modifier.fillMaxWidth().padding(horizontal=12.dp).heightIn(min=48.dp).testTag("pdp-cart-receipt")){
                    Text(zText("কার্ট কার্যক্রমের রসিদ দেখুন","View cart action receipt"))
                }
            }
            state.pendingCompanionAnchor?.let{anchor ->
                OutlinedButton(onClick={openPage(state.pendingCompanionRoute?:"frequently-bought-together",if(state.pendingCompanionRoute=="quick-order")"" else "productId="+android.net.Uri.encode(anchor))},
                    modifier=Modifier.fillMaxWidth().padding(horizontal=12.dp).heightIn(min=48.dp).testTag("pdp-companion-recovery")){
                    Text(zText("আগের একসঙ্গে কার্ট যোগের রসিদ যাচাই করুন","Check the original related-listing cart receipt"))
                }
            }
            if (state.staleListing && product != null) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Showing saved listing details. Refresh to check price and availability.", modifier = Modifier.weight(1f), fontSize = 12.sp)
                    TextButton(enabled = !state.checkingListing, onClick = { vm.load(productId, initialVariantId) }) { Text("Retry") }
                }
            }
            when {
                state.loading -> PdpLoading()
                state.error != null -> PdpError(state.error.orEmpty()) { vm.load(productId, initialVariantId) }
                product != null -> LazyColumn(
                    state = listState,
                    modifier = Modifier.weight(1f).fillMaxWidth().testTag("native-pdp-scroll"),
                ) {
                    item(key = "gallery") {
                        Gallery(product,state.serverUrl,state.wishlisted,vm::toggleWishlist) { index ->
                            imageIndex=index; panel=PdpReferencePanel.Images
                        }
                    }
                    item(key = "info") {
                        // t229e: recomposition confinement — pass the exact
                        // fields this section reads, NOT the whole PdpUiState.
                        // The broad object made every unrelated state change
                        // (toast set/cleared, qaLoading, askingQuestion, the
                        // qa list refresh, wishlist probe) structurally unequal
                        // and recomposed the entire info block (name/price/
                        // tier table/variant chips/stepper) on the PDP.
                        ProductInfo(
                            product = product,
                            quantityInput = state.quantityInput,
                            quantity = state.quantity,
                            selectedVariantId = state.selectedVariantId,
                            applicablePrice = vm.applicablePrice(),
                            vm = vm,
                            openVariantReview={panel=PdpReferencePanel.Variants},
                        )
                    }
                    item(key = "variant-route") {
                        if(product.variants.isNotEmpty()) OutlinedButton(
                            onClick={openPage("product-variants","productId="+android.net.Uri.encode(product.id)+
                                state.selectedVariantId?.let{"&variantId="+android.net.Uri.encode(it)}.orEmpty())},
                            modifier=Modifier.fillMaxWidth().padding(horizontal=16.dp).heightIn(min=48.dp).testTag("pdp-all-variants")){
                            Text(zText("পণ্যের ধরন ও পরিমাণ","Product variants and quantity"))
                        }
                    }
                    item(key = "bulk-order-route") {
                        OutlinedButton(onClick={openPage("bulk-order-form","productId="+android.net.Uri.encode(product.id)+
                            state.selectedVariantId?.let{"&variantId="+android.net.Uri.encode(it)}.orEmpty()+
                            "&quantity="+android.net.Uri.encode(state.quantityInput))},
                            modifier=Modifier.fillMaxWidth().padding(horizontal=16.dp).heightIn(min=48.dp).testTag("pdp-bulk-order")){
                            Text(zText("বাল্ক অর্ডার","Bulk order"))
                        }
                    }
                    item(key = "companion-route") {
                        OutlinedButton(onClick={openPage("frequently-bought-together","productId="+android.net.Uri.encode(product.id))},
                            modifier=Modifier.fillMaxWidth().padding(horizontal=16.dp).heightIn(min=48.dp).testTag("pdp-buy-together")){
                            Text(zText("দোকানের জন্য মিলিয়ে স্টক করুন","Stock related products"))
                        }
                    }
                    item(key = "sample") {
                        OutlinedButton(enabled=state.purchaseReady,onClick={
                            if(!state.authed) openPage("login","") else openPage("my-samples","requestProductId="+android.net.Uri.encode(product.id)+
                                state.selectedVariantId?.let {"&optionId="+android.net.Uri.encode(it)}.orEmpty())
                        },modifier=Modifier.fillMaxWidth().padding(horizontal=16.dp).testTag("pdp-request-sample")) {Text("Request a supplier sample")}
                    }
                    item(key = "tabs") {
                        // t229e: same confinement as the info item — the tabs
                        // section only needs the spec/qa slice of the state.
                        TabsSection(
                            product = product,
                            specifications = state.specifications,
                            qa = state.qa,
                            qaLoading = state.qaLoading,
                            qaUnavailable=state.qaUnavailable,
                            specsLoading=state.specsLoading,
                            specsUnavailable=state.specsUnavailable,
                            askingQuestion = state.askingQuestion,
                            vm = vm,
                        )
                    }
                    item(key = "supplier") { SupplierCard(product, openPage, onIdentity={panel=PdpReferencePanel.Supplier}) }
                    item { Spacer(Modifier.height(20.dp)) }
                }
            }
            if(product != null && state.error == null && !state.loading) {
                Surface(color=MaterialTheme.colorScheme.surfaceContainer,modifier=Modifier.fillMaxWidth()) {
                    Column {
                        HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
                        ActionRow(canPurchase=vm.canPurchaseReviewed(),adding=state.addingToCart,
                            justAdded=state.justAdded,onAddToCart=vm::addToCart,onBuyNow=vm::buyNow)
                    }
                }
            }
        }

        SnackbarHost(
            hostState = snackbar,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = if (product != null) 84.dp else 16.dp),
        )
    }

    if (showQr && product != null) {
        QrDialog(
            productName = product.name,
            url = productUrl(product.id, state.serverUrl, context),
            onDismiss = { showQr = false },
        )
    }
}

internal fun productShareText(name: String, listingUrl: String): String = "$name\n$listingUrl"

/** Deep link the SPA consumes on boot — ?page=product-detail&productId=<id>. */
private fun productUrl(productId: String, serverUrl: String, context: android.content.Context): String {
    val base = serverUrl.ifBlank { ServerConfig.cached(context) ?: "https://zylod.com" }
    return base.trimEnd('/') + "/?page=product-detail&productId=" + android.net.Uri.encode(productId)
}

@Composable
private fun PdpTopBar(onBack: () -> Unit, onShare: () -> Unit, onQr: () -> Unit, onMedia: (() -> Unit)?) {
    var expanded by remember { mutableStateOf(false) }
    Surface(color=MaterialTheme.colorScheme.background,modifier=Modifier.fillMaxWidth()) {
        Column {
            Row(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(horizontal=6.dp),verticalAlignment=Alignment.CenterVertically) {
                IconButton(onClick=onBack,modifier=Modifier.size(48.dp)) {
                    Icon(Icons.AutoMirrored.Outlined.ArrowBack,zText("ফিরে যান","Go back"))
                }
                Text(zText("পণ্যের বিস্তারিত","Product details"),fontSize=18.sp,fontWeight=FontWeight.Bold,
                    modifier=Modifier.weight(1f).padding(vertical=8.dp))
                Box {
                    IconButton(onClick={expanded=true},modifier=Modifier.size(48.dp).testTag("pdp-more")){
                        Icon(ZylodIcons.glyph("MoreHorizontal"),zText("অন্য বিকল্প","More options"))
                    }
                    DropdownMenu(expanded=expanded,onDismissRequest={expanded=false}) {
                        DropdownMenuItem(text={Text(zText("শেয়ার করুন","Share"))},onClick={expanded=false;onShare()})
                        DropdownMenuItem(text={Text(zText("কিউআর কোড","QR code"))},onClick={expanded=false;onQr()})
                        if(onMedia!=null)DropdownMenuItem(text={Text(zText("ভিডিও ও মিডিয়া","Video and media"))},
                            modifier=Modifier.testTag("pdp-open-media"),onClick={expanded=false;onMedia()})
                    }
                }
            }
            HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
        }
    }
}

@Composable
private fun Gallery(product: ProductDetailDto, server: String, wishlisted:Boolean, onWishlist:()->Unit,onOpen:(Int)->Unit) {
    val images=product.galleryImages
    val lang=LocalZylodLanguage.current
    val pagerState=rememberPagerState(pageCount={images.size})
    Box(Modifier.padding(horizontal=14.dp,vertical=12.dp).fillMaxWidth().aspectRatio(2.05f)
        .clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceContainer)) {
        if(images.isEmpty()) {
            Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center){
                Text(zText("এই পণ্যের ছবি দেওয়া হয়নি","No product image supplied"),
                    color=MaterialTheme.colorScheme.onSurfaceVariant,fontSize=13.sp)
            }
        } else HorizontalPager(state=pagerState,modifier=Modifier.fillMaxSize()){page->
            val url=productMediaUrl(images[page],server)
            var failed by remember(url){mutableStateOf(url==null)}
            var loaded by remember(url){mutableStateOf(false)}
            Box(Modifier.fillMaxSize().testTag("pdp-gallery-image-$page").clickable(role=Role.Button,onClick={onOpen(page)}),
                contentAlignment=Alignment.Center){
                if(!failed)AsyncImage(model=ImageRequest.Builder(LocalContext.current).data(url).crossfade(200).build(),
                    contentDescription=zText("পণ্যের ছবি বড় করে দেখুন ","Enlarge product image ")+lang.digits((page+1).toString()),
                    contentScale=ContentScale.Fit,modifier=Modifier.fillMaxSize().padding(6.dp)
                        .then(if(loaded)Modifier.testTag("pdp-gallery-loaded-$page") else Modifier),
                    onSuccess={loaded=true},onError={failed=true;loaded=false})
                else Text(zText("ছবি লোড করা যায়নি · আবার চেষ্টা করুন","Image unavailable · Retry"),fontSize=13.sp)
            }
        }
        if(images.size>1)GalleryDots(pagerState,images.size,Modifier.align(Alignment.BottomCenter).padding(bottom=8.dp))
        Surface(color=MaterialTheme.colorScheme.background.copy(alpha=.9f),shape=CircleShape,
            modifier=Modifier.align(Alignment.TopEnd).padding(5.dp)){
            WishlistHeart(wishlisted,onWishlist)
        }
        if(product.stockQuantity<=0.0)BadgeChip(zText("স্টক নেই","Out of stock"),Modifier.align(Alignment.TopStart).padding(8.dp),destructive=true)
        else if(product.isCustomizable)BadgeChip(zText("কাস্টমাইজ করা যায়","Customizable"),Modifier.align(Alignment.TopStart).padding(8.dp))
    }
}

/**
 * Gallery pager dot indicators (mobile-product-detail-page.tsx dots).
 * t229h: extracted from [Gallery] — this composable owns the ONLY
 * pagerState.currentPage read, so a page-settle invalidation recomposes
 * just the dot row; the HorizontalPager call and badge chips above are no
 * longer re-executed on every swipe.
 */
@Composable
private fun GalleryDots(pagerState: PagerState, count: Int, modifier: Modifier = Modifier) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = modifier,
    ) {
        repeat(count) { index ->
            val active = pagerState.currentPage == index
            Box(
                Modifier
                    .size(width = if (active) 16.dp else 8.dp, height = 8.dp)
                    .background(
                        if (active) {
                            MaterialTheme.colorScheme.primary
                        } else {
                            MaterialTheme.colorScheme.outline
                        },
                        RoundedCornerShape(50),
                    ),
            )
        }
    }
}

@Composable
private fun BadgeChip(text: String, modifier: Modifier = Modifier, destructive: Boolean = false) {
    Surface(
        shape = RoundedCornerShape(6.dp),
        color = if (destructive) {
            MaterialTheme.colorScheme.error
        } else {
            MaterialTheme.colorScheme.surfaceContainerHighest
        },
        border = if (destructive) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
        modifier = modifier,
    ) {
        Text(
            text,
            fontSize = 10.sp,
            fontWeight = FontWeight.Medium,
            color = if (destructive) {
                MaterialTheme.colorScheme.onError
            } else {
                MaterialTheme.colorScheme.onSurface
            },
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
        )
    }
}

@Composable
private fun ProductInfo(
    product: ProductDetailDto,
    quantityInput: String,
    quantity: Double?,
    selectedVariantId: String?,
    applicablePrice: Double?,
    vm: ProductDetailViewModel,
    openVariantReview: () -> Unit,
) {
    val lang=LocalZylodLanguage.current
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 8.dp),
    ) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 16.dp)) {
            Text(product.name,fontSize=18.sp,fontWeight=FontWeight.Bold,lineHeight=24.sp,
                modifier=Modifier.fillMaxWidth().testTag("pdp-product-name"))

            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 6.dp)) {
                StarRow(rating = product.ratingAvg.toInt().coerceIn(0, 5), starSize = 14)
                Spacer(Modifier.width(6.dp))
                Text(
                    if (product.reviewCount > 0) "${product.ratingAvg} (${product.reviewCount} reviews)" else "No reviews yet",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (product.soldCount > 0) {
                    Spacer(Modifier.width(6.dp))
                    Text(
                        "• ${compact(product.soldCount.toLong())} sold",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            // Price belongs to the exact valid selected SKU and quantity.
            val orderUnit = wholesaleOrderUnit(product.unit, product.bundleSize)
            val displayUnit = pdpUnit(orderUnit)
            val selected = product.selectedVariant(selectedVariantId)
            val selectedIdentityKnown = selected?.let { validRecordedVariantIdentity(it.variantName, it.variantValue, it.skuWire) } == true
            Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.padding(top = 10.dp)) {
                Text(
                    applicablePrice?.let{lang.digits(pdpExactBdt(it))} ?: if (product.variants.isNotEmpty() && selected == null) zText("ভ্যারিয়েন্ট বাছুন","Choose a variant") else if (selected != null && !selectedIdentityKnown) zText("ভ্যারিয়েন্ট পাওয়া যাচ্ছে না","Option unavailable") else zText("পরিমাণ যাচাই করুন","Check quantity"),
                    fontSize = if (applicablePrice != null) 22.sp else 16.sp,
                    fontWeight = FontWeight.Black,
                    color = MaterialTheme.colorScheme.primary,
                )
                if (applicablePrice != null) {
                    Spacer(Modifier.width(6.dp))
                    Text("/ " + displayUnit, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if(product.currency!="BDT") {
                Text(zText("এই পণ্যের মূল্য "+(product.currency?: "অজানা")+" মুদ্রায় দেওয়া হয়েছে। BDT রূপান্তর করা হয়নি।",
                    "This listing uses "+(product.currency?: "an unknown currency")+". No conversion to BDT was made."),
                    color=MaterialTheme.colorScheme.error,fontSize=12.sp,modifier=Modifier.testTag("pdp-unsupported-currency"))
            }
            if(product.bundleSize?.let{!it.isFinite()||it<1}==true)
                Text(zText("ক্রয়ের প্যাকের তথ্য যাচাই করা যায়নি।","The recorded purchase pack is not usable."),
                    color=MaterialTheme.colorScheme.error,fontSize=12.sp,modifier=Modifier.testTag("pdp-invalid-basis"))
            wholesaleBundleLabel(product.unit, product.bundleSize)?.let {
                val count=product.bundleSize
                val label=if(count!=null)zText("প্রতি প্যাকে "+lang.digits(exactQuantityText(count))+" "+pdpUnit(product.unit.orEmpty()),it) else it
                Text(label,fontSize=12.sp,fontWeight=FontWeight.Medium,color=MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier=Modifier.padding(top=4.dp).testTag("pdp-bundle-basis"))
            }
            OutlinedButton(onClick=openVariantReview,modifier=Modifier.fillMaxWidth().padding(top=10.dp).heightIn(min=56.dp).testTag("pdp-open-variant-review")){
                Column(Modifier.fillMaxWidth()){
                    Text(zText("ন্যূনতম "+lang.digits(exactQuantityText(product.moq))+" "+displayUnit,
                        "Minimum "+exactQuantityText(product.moq)+" "+orderUnit),fontSize=15.sp,fontWeight=FontWeight.Bold)
                    Text(zText("ভ্যারিয়েন্ট ও পরিমাণ যাচাই করুন","Review options and quantity"),fontSize=12.sp)
                }
            }
            if (selected?.priceOverride != null) {
                Text(zText("নির্বাচিত ভ্যারিয়েন্টের নিজস্ব মূল্য রয়েছে।","Selected variant has its own unit price."), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp))
            } else if (product.priceTiers.isNotEmpty()) {
                TierTable(tiers = product.priceTiers, quantity = quantity, unit = displayUnit)
            }

            if (product.variants.isNotEmpty()) {
                Text(
                    zText("ভ্যারিয়েন্ট","Variants"),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 14.dp),
                )
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.padding(top = 8.dp),
                ) {
                    // t216: stable keys (was a positional count overload) —
                    // selecting a variant only recomposes the affected chips.
                    items(product.variants, key = { it.id }, contentType = { "variant" }) { variant ->
                        val selected = selectedVariantId == variant.id
                        val outOfStock = minOf(product.stockQuantity, variant.stockQuantity) < product.moq
                        val actualIdentity = validRecordedVariantIdentity(variant.variantName, variant.variantValue, variant.skuWire)
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = when {
                                selected -> MaterialTheme.colorScheme.primary
                                outOfStock -> MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f)
                                else -> MaterialTheme.colorScheme.surfaceVariant
                            },
                            border = BorderStroke(
                                1.dp,
                                if (selected) {
                                    MaterialTheme.colorScheme.primary
                                } else {
                                    MaterialTheme.colorScheme.outline.copy(alpha = 0.4f)
                                },
                            ),
                            modifier = Modifier.heightIn(min=48.dp).widthIn(min=48.dp).testTag("pdp-variant-" + variant.id)
                                .selectable(selected = selected, enabled = !outOfStock && actualIdentity, role = Role.RadioButton) {
                                    vm.selectVariant(variant.id)
                                },
                        ) {
                            Text(
                                (if (actualIdentity) "${variant.variantName}: ${variant.variantValue}" else "Option details unavailable") + (if (outOfStock) " · below MOQ" else ""),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                                color = when {
                                    selected -> MaterialTheme.colorScheme.onPrimary
                                    outOfStock -> MaterialTheme.colorScheme.outline
                                    else -> MaterialTheme.colorScheme.onSurface
                                },
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            )
                        }
                    }
                }
                if (selected != null) Text(
                    if (selectedIdentityKnown) recordedSku(selected.skuWire)?.let { "SKU $it" } ?: "No SKU assigned" else "Actual option identity is unavailable",
                    fontSize = 11.sp, color = if (selectedIdentityKnown) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(top = 5.dp).testTag("pdp-selected-sku"),
                )
            }

            // The literal MOQ is never ceiled. Input accepts exact decimals
            // on the server's 0.01 grid, with explicit bounds/variant errors.
            val stock = product.purchaseStock(selectedVariantId)
            val cap = wholesaleQuantityCap(stock, product.maxOrderQty)
            val issue = product.purchaseIssue(quantityInput, selectedVariantId)
            val selectedValid = product.variants.isEmpty() || selectedIdentityKnown
            Column(Modifier.fillMaxWidth().padding(top = 14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(zText("পরিমাণ (ন্যূনতম: "+lang.digits(exactQuantityText(product.moq))+")","Quantity (MOQ: "+exactQuantityText(product.moq)+")"), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
                    Text(displayUnit, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                QuantityStepper(
                    quantityInput = quantityInput,
                    enabled = selectedValid && cap >= product.moq,
                    inputError = issue != null && selectedValid,
                    onInputChange = vm::setQuantityInput,
                    onAdjust = vm::adjustQuantity,
                )
                if (selectedValid && cap >= product.moq) Text(zText("সর্বোচ্চ "+lang.digits(exactQuantityText(cap))+" "+displayUnit,"Available up to "+exactQuantityText(cap)+" "+orderUnit), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (issue != null) Text(issue, fontSize = 11.sp, color = if (selectedValid || selected != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.testTag("pdp-quantity-issue"))
            }
        }
    }
}

@Composable
private fun WishlistHeart(wishlisted: Boolean, onToggle: () -> Unit) {
    val scale = remember { Animatable(1f) }
    LaunchedEffect(wishlisted) {
        scale.snapTo(0.72f)
        scale.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium))
    }
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .size(48.dp)
            .testTag("pdp-wishlist")
            .clickable(onClick = onToggle),
    ) {
        Icon(
            if (wishlisted) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
            if (wishlisted) "Remove from wishlist" else "Add to wishlist",
            tint = if (wishlisted) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier
                .size(22.dp)
                .graphicsLayer { scaleX = scale.value; scaleY = scale.value },
        )
    }
}

/** Tier table with the active row highlighted (mobile-product-detail-page.tsx:296-333). */
@Composable
private fun TierTable(tiers: List<PriceTierDto>, quantity: Double?, unit: String) {
    val lang=LocalZylodLanguage.current
    Column(Modifier.padding(top=14.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
        Text(zText("পরিমাণভিত্তিক মূল্য","Tiered pricing"),fontSize=16.sp,fontWeight=FontWeight.Bold)
        OutlinedCard(Modifier.fillMaxWidth().testTag("pdp-tier-table")){
            Column(Modifier.padding(horizontal=12.dp)){
                tiers.forEachIndexed{index,tier->
                    val active=quantity!=null && quantity>=tier.minQty && (tier.maxQty==null || quantity<=tier.maxQty)
                    Row(Modifier.fillMaxWidth().heightIn(min=40.dp).background(if(active)MaterialTheme.colorScheme.primary.copy(alpha=.06f) else Color.Transparent)
                        .padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically){
                        val range=exactQuantityText(tier.minQty)+(tier.maxQty?.let{"–"+exactQuantityText(it)}?:"+")
                        Text(lang.digits(range)+" "+unit,fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant,modifier=Modifier.weight(1f))
                        Text(lang.digits(pdpExactBdt(tier.pricePerUnit)),fontSize=14.sp,fontWeight=FontWeight.Bold,
                            modifier=Modifier.testTag("pdp-tier-price-$index"))
                    }
                    if(index!=tiers.lastIndex)HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
                }
            }
        }
    }
}

@Composable
private fun QuantityStepper(
    quantityInput: String,
    enabled: Boolean,
    inputError: Boolean,
    onInputChange: (String) -> Unit,
    onAdjust: (Int) -> Unit,
) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = { onAdjust(-1) }, enabled = enabled, modifier = Modifier.size(48.dp).testTag("pdp-quantity-minus")) {
            Icon(Icons.Outlined.Remove, "Decrease quantity")
        }
        OutlinedTextField(
            value = quantityInput,
            onValueChange = onInputChange,
            singleLine = true,
            enabled = enabled,
            isError = inputError,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
            textStyle = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center),
            modifier = Modifier.weight(1f).testTag("pdp-quantity-input"),
        )
        IconButton(onClick = { onAdjust(1) }, enabled = enabled, modifier = Modifier.size(48.dp).testTag("pdp-quantity-plus")) {
            Icon(Icons.Outlined.Add, "Increase quantity")
        }
    }
}

@Composable
private fun ActionRow(canPurchase:Boolean,adding:Boolean,justAdded:Boolean,onAddToCart:()->Unit,onBuyNow:()->Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal=14.dp,vertical=9.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        OutlinedButton(onClick=onBuyNow,enabled=canPurchase&&!adding,shape=RoundedCornerShape(12.dp),
            modifier=Modifier.weight(1f).heightIn(min=48.dp).testTag("pdp-buy-now")){
            Text(zText("এখনই কিনুন","Buy now"),fontSize=14.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.Center)
        }
        Button(onClick=onAddToCart,enabled=canPurchase&&!adding,shape=RoundedCornerShape(12.dp),
            modifier=Modifier.weight(1f).heightIn(min=48.dp).testTag("pdp-add-to-cart")){
            if(adding){CircularProgressIndicator(Modifier.size(16.dp),strokeWidth=2.dp);Spacer(Modifier.width(5.dp))}
            Text(when{adding->zText("যোগ হচ্ছে…","Adding…");justAdded->zText("কার্টে যোগ হয়েছে","Added to cart");else->zText("কার্টে যোগ করুন","Add to Cart")},
                fontSize=14.sp,fontWeight=FontWeight.Bold,textAlign=TextAlign.Center)
        }
    }
}

private enum class PdpTab { DETAILS, SPECS, REVIEWS, QA }

@Composable
private fun TabsSection(product:ProductDetailDto,specifications:Map<String,String>,qa:List<ProductQaItemDto>,
    qaLoading:Boolean,qaUnavailable:Boolean,specsLoading:Boolean,specsUnavailable:Boolean,askingQuestion:Boolean,vm:ProductDetailViewModel) {
    var selected by rememberSaveable(product.id){mutableStateOf<PdpTab?>(null)}
    val details=selected==PdpTab.DETAILS||selected==PdpTab.SPECS
    val reviews=selected==PdpTab.REVIEWS||selected==PdpTab.QA
    Column(Modifier.fillMaxWidth().padding(horizontal=14.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
        PdpReferenceRow(zText("পণ্যের বিবরণ ও মাপ","Product description and sizes"),"pdp-details-section",details){
            selected=if(details)null else PdpTab.DETAILS
        }
        if(details)OutlinedCard(Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={selected=PdpTab.DETAILS},modifier=Modifier.weight(1f).heightIn(min=48.dp)){
                        Text(zText("বিবরণ","Details"))
                    }
                    OutlinedButton(onClick={selected=PdpTab.SPECS},modifier=Modifier.weight(1f).heightIn(min=48.dp)){
                        Text(zText("মাপ/তথ্য","Specs"))
                    }
                }
                if(selected==PdpTab.DETAILS)DetailsTab(product) else {
                    if(specsLoading)CircularProgressIndicator(Modifier.size(24.dp),strokeWidth=2.dp)
                    else if(specsUnavailable){
                        Text(zText("পণ্যের অতিরিক্ত তথ্য লোড করা যায়নি।","Additional product specifications could not be loaded."),color=MaterialTheme.colorScheme.error)
                        TextButton(onClick={vm.load(product.id)}){Text(zText("আবার চেষ্টা করুন","Retry"))}
                    }
                    if(!specsLoading&&(!specsUnavailable||specifications.isNotEmpty()))SpecsTab(specifications)
                }
            }
        }
        PdpReferenceRow(zText("পর্যালোচনা ও প্রশ্নোত্তর","Reviews and questions"),"pdp-reviews-section",reviews){
            selected=if(reviews)null else PdpTab.REVIEWS
        }
        if(reviews)OutlinedCard(Modifier.fillMaxWidth()){
            Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                    OutlinedButton(onClick={selected=PdpTab.REVIEWS},modifier=Modifier.weight(1f).heightIn(min=48.dp)){
                        Text(zText("পর্যালোচনা","Reviews"))
                    }
                    OutlinedButton(onClick={selected=PdpTab.QA},modifier=Modifier.weight(1f).heightIn(min=48.dp)){
                        Text(zText("প্রশ্নোত্তর","Q&A"))
                    }
                }
                if(selected==PdpTab.REVIEWS)ReviewsTab(product) else {
                    if(qaUnavailable && !qaLoading){
                        Text(zText("বর্তমান প্রশ্নোত্তর লোড হয়নি।","Current questions could not be loaded."),color=MaterialTheme.colorScheme.error)
                        TextButton(onClick={vm.load(product.id)}){Text(zText("আবার চেষ্টা করুন","Retry"))}
                    }
                    if(!qaUnavailable||qa.isNotEmpty()||qaLoading)QaTab(qa,qaLoading,askingQuestion,vm)
                }
            }
        }
    }
}

@Composable
private fun PdpReferenceRow(title:String,tag:String,expanded:Boolean,onClick:()->Unit){
    OutlinedCard(Modifier.fillMaxWidth().heightIn(min=56.dp).testTag(tag).clickable(role=Role.Button,onClick=onClick)){
        Row(Modifier.fillMaxWidth().padding(horizontal=12.dp,vertical=10.dp),verticalAlignment=Alignment.CenterVertically){
            Box(Modifier.size(34.dp).background(MaterialTheme.colorScheme.secondaryContainer,RoundedCornerShape(9.dp)),contentAlignment=Alignment.Center){
                Icon(ZylodIcons.glyph("Package"),null,tint=MaterialTheme.colorScheme.primary,modifier=Modifier.size(20.dp))
            }
            Spacer(Modifier.width(10.dp));Text(title,modifier=Modifier.weight(1f),fontSize=15.sp,fontWeight=FontWeight.Bold)
            Icon(ZylodIcons.glyph(if(expanded)"ExpandMore" else "KeyboardArrowRight"),null,modifier=Modifier.size(20.dp))
        }
    }
}

@Composable
private fun DetailsTab(product: ProductDetailDto) {
    val lang=LocalZylodLanguage.current
    val unit=pdpUnit(wholesaleOrderUnit(product.unit,product.bundleSize))
    Column {
        Text(
            product.description?.takeIf(String::isNotBlank) ?: zText("পণ্যের বিবরণ দেওয়া হয়নি।","No description available."),
            fontSize = 13.sp,
            lineHeight = 20.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.padding(top = 16.dp),
        ) {
            InfoTile(
                zText("স্টকে আছে","In stock"),
                lang.digits(exactQuantityText(product.stockQuantity))+" "+unit,
                Modifier.weight(1f),
            )
            InfoTile(zText("ন্যূনতম অর্ডার","Minimum order"),lang.digits(exactQuantityText(product.moq))+" "+unit,Modifier.weight(1f))
        }
        product.brand?.takeIf { it.isNotBlank() }?.let { brand ->
            InfoTile("Brand", brand, Modifier.fillMaxWidth().padding(top = 12.dp))
        }
    }
}

@Composable
private fun SpecsTab(specifications: Map<String, String>) {
    if (specifications.isEmpty()) {
        EmptyTabText(zText("পণ্যের অতিরিক্ত তথ্য দেওয়া হয়নি।","No specifications available."))
        return
    }
    Column {
        specifications.entries.forEachIndexed { index, entry ->
            Row(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
                Text(
                    entry.key,
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    entry.value,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    textAlign = TextAlign.End,
                    modifier = Modifier.weight(1.4f),
                )
            }
            if (index != specifications.size - 1) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.3f))
            }
        }
    }
}

@Composable
private fun ReviewsTab(product: ProductDetailDto) {
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(product.ratingAvg.toString(), fontSize = 28.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(10.dp))
            Column {
                StarRow(rating = product.ratingAvg.toInt().coerceIn(0, 5), starSize = 12)
                Text(
                    "${product.reviewCount} reviews",
                    fontSize = 10.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
        HorizontalDivider(
            Modifier.padding(vertical = 12.dp),
            color = MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
        )
        if (product.reviews.isEmpty()) {
            EmptyTabText(zText("এখনও কোনো পর্যালোচনা নেই।","No reviews yet."))
            return
        }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            product.reviews.take(10).forEach { review -> ReviewCard(review) }
        }
    }
}

@Composable
private fun ReviewCard(review: ReviewDto) {
    val extra = LocalZylodExtra.current
    Surface(
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f),
        shape = RoundedCornerShape(8.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(28.dp)
                        .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.1f), CircleShape),
                ) {
                    Text(
                        (review.buyer?.buyerProfile?.fullName ?: "A").take(1).uppercase(),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        review.buyer?.buyerProfile?.fullName ?: "Anonymous",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        StarRow(rating = review.rating.coerceIn(0, 5), starSize = 10)
                        review.createdAt?.let {
                            Spacer(Modifier.width(6.dp))
                            Text(it.take(10), fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            review.comment?.let {
                Text(
                    it,
                    fontSize = 12.sp,
                    lineHeight = 18.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
            if (review.verifiedPurchase) {
                Text(
                    "✓ Verified purchase",
                    fontSize = 10.sp,
                    color = extra.success,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            review.replies.forEach { reply ->
                Surface(
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    shape = RoundedCornerShape(6.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.3f)),
                    modifier = Modifier
                        .padding(top = 8.dp, start = 24.dp)
                        .fillMaxWidth(),
                ) {
                    Column(Modifier.padding(8.dp)) {
                        Text(
                            "${reply.buyer?.buyerProfile?.fullName ?: "Seller"} replied:",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        Text(
                            reply.comment ?: "",
                            fontSize = 10.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                }
            }
        }
    }
}

/**
 * Q&A — t209: the REAL rail. The previous tab was a declared dead-end
 * ("Q&A isn't available in the app yet") while GET/POST /api/products/{id}/qa
 * exist server-side: the GET is PUBLIC (qa/route.ts) and the POST
 * authenticates via the Bearer header the shared OkHttp client already
 * attaches (extractToken, src/lib/auth.ts:115). Questions + answers render
 * from the live fetch; asking requires a session (guest → the established
 * sign-in nudge). Posting questions stays rate-limited server-side
 * (product-qa-ask 5/min) — no client bypass.
 */
@Composable
private fun QaTab(
    qa: List<ProductQaItemDto>,
    qaLoading: Boolean,
    askingQuestion: Boolean,
    vm: ProductDetailViewModel,
) {
    // rememberSaveable — the ask dialog and its draft survive rotation /
    // process death (every other form in the PDP family already does).
    var askOpen by rememberSaveable { mutableStateOf(false) }
    var draft by rememberSaveable { mutableStateOf("") }

    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "Buyer questions",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = { askOpen = true }, enabled = !askingQuestion) {
                Text("Ask a question", fontSize = 12.sp)
            }
        }
        if (qa.isEmpty()) {
            EmptyTabText(
                if (qaLoading) {
                    "Loading questions…"
                } else {
                    "No questions yet — ask the supplier about MOQ, bulk pricing or shipping."
                },
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                qa.take(20).forEach { entry -> QaCard(entry) }
            }
        }
    }

    if (askOpen) {
        AlertDialog(
            onDismissRequest = { if (!askingQuestion) askOpen = false },
            title = { Text("Ask the supplier", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column {
                    Text(
                        "Ask about MOQ, bulk pricing, lead time or shipping. The product's " +
                            "supplier is notified and answers publicly on this product page.",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(10.dp))
                    OutlinedTextField(
                        value = draft,
                        onValueChange = { draft = it.take(500) },
                        placeholder = { Text("Your question (5–500 characters)", fontSize = 12.sp) },
                        shape = MaterialTheme.shapes.small,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontSize = 13.sp),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val question = draft
                        askOpen = false
                        draft = ""
                        vm.askQuestion(question)
                    },
                    enabled = draft.trim().length in 5..500 && !askingQuestion,
                ) {
                    Text("Post question", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = { TextButton(onClick = { askOpen = false }) { Text("Cancel") } },
            shape = RoundedCornerShape(14.dp),
        )
    }
}

/** One question row — asked line + the supplier's answer block when present. */
@Composable
private fun QaCard(qa: ProductQaItemDto) {
    val extra = LocalZylodExtra.current
    Surface(
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f),
        shape = RoundedCornerShape(8.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Text(
                    "Q",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier
                        .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.1f), CircleShape)
                        .padding(horizontal = 7.dp, vertical = 2.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    qa.question,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier.weight(1f),
                )
            }
            Text(
                buildString {
                    append(qa.askedBy?.takeIf(String::isNotBlank) ?: "Buyer")
                    qa.askedAt?.takeIf(String::isNotBlank)?.let { append(" · ").append(it.take(10)) }
                },
                fontSize = 10.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
            val answer = qa.answer?.takeIf(String::isNotBlank)
            if (answer != null) {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    shape = RoundedCornerShape(6.dp),
                    modifier = Modifier
                        .padding(top = 8.dp, start = 24.dp)
                        .fillMaxWidth(),
                ) {
                    Column(Modifier.padding(8.dp)) {
                        Text("Supplier answered:", fontSize = 10.sp, fontWeight = FontWeight.Medium)
                        Text(
                            answer,
                            fontSize = 10.sp,
                            lineHeight = 14.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                }
            } else {
                Text(
                    "Awaiting the supplier's answer",
                    fontSize = 10.sp,
                    color = extra.warning,
                    modifier = Modifier.padding(top = 8.dp, start = 24.dp),
                )
            }
        }
    }
}

@Composable
private fun EmptyTabText(text: String) {
    Text(
        text,
        fontSize = 12.sp,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 16.dp),
    )
}

@Composable
private fun SupplierCard(product: ProductDetailDto, openPage: (String, String) -> Unit, onIdentity:()->Unit) {
    val supplier = product.supplier ?: return
    val extra = LocalZylodExtra.current
    val verified = supplier.verificationStatus == "approved"
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 8.dp),
    ) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(40.dp)
                        .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.1f), CircleShape),
                ) {
                    Icon(Icons.Outlined.Storefront, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                }
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            supplier.companyName ?: "Supplier",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            // t219 audit: unconstrained here, a long company name
                            // consumed the whole row and squeezed the UNVERIFIED
                            // chip to zero width. fill=false keeps short names
                            // left-aligned next to the chip; long names ellipsize
                            // into the remaining space instead of starving it.
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (!verified) {
                            Spacer(Modifier.width(6.dp))
                            Text(
                                "UNVERIFIED",
                                fontSize = 8.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 0.5.sp,
                                color = extra.warning,
                                modifier = Modifier
                                    .background(extra.warning.copy(alpha = 0.12f), RoundedCornerShape(4.dp))
                                    .padding(horizontal = 5.dp, vertical = 2.dp),
                            )
                        }
                    }
                    Text(
                        supplier.city ?: "—",
                        fontSize = 10.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
                Button(
                    onClick = { openPage("supplier-profile", "supplierId=${supplier.id}") },
                    shape = MaterialTheme.shapes.small,
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.primary),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                    modifier = Modifier.height(30.dp),
                ) {
                    Text("Visit Store", fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                }
            }
            OutlinedButton(onClick=onIdentity,modifier=Modifier.fillMaxWidth().padding(top=8.dp).heightIn(min=48.dp).testTag("pdp-open-supplier-identity")) {
                Text(zText("সরবরাহকারীর পরিচয়","Supplier identity"))
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.padding(top = 12.dp),
            ) {
                InfoTile("Rating", supplier.ratingAvg.toString(), Modifier.weight(1f))
                InfoTile("Reviews", supplier.ratingCount.toString(), Modifier.weight(1f))
                InfoTile("Product reviews", product.reviewCount.toString(), Modifier.weight(1f))
            }
        }
    }
}

/** PDP loading state — the ONE native loading animation: Material3
 *  CircularProgressIndicator (theme-colored by default), same centered Box
 *  pattern as the WebScreen bootstrap loader (WebScreen.kt). Replaces the
 *  former shimmer skeleton (PdpSkeleton/SkeletonBox, removed). */
@Composable
private fun PdpLoading() {
    Box(
        Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator()
    }
}

@Composable
private fun PdpError(message: String, onRetry: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = Modifier.fillMaxSize().padding(32.dp),
    ) {
        Icon(Icons.Outlined.Inventory2, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(44.dp))
        Spacer(Modifier.height(14.dp))
        Text(message, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        Button(
            onClick = onRetry,
            shape = RoundedCornerShape(50),
            colors = ButtonDefaults.buttonColors(
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
            ),
            modifier = Modifier.padding(top = 18.dp),
        ) {
            Text("Retry", fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun QrDialog(productName: String, url: String, onDismiss: () -> Unit) {
    // t216 follow-up: the 420×420 zxing encode + pixel loop ran synchronously
    // during composition (main-thread jank). It now completes on
    // Dispatchers.Default; until it lands, the dialog holds a same-size 220dp
    // surface so the layout never jumps.
    val qrBitmap by androidx.compose.runtime.produceState<android.graphics.Bitmap?>(initialValue = null, key1 = url) {
        value = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) {
            generateQrBitmap(url, QR_SIZE)
        }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Product QR Code", fontSize = 16.sp, fontWeight = FontWeight.Bold) },
        text = {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    productName,
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(12.dp))
                val qr = qrBitmap
                if (qr != null) {
                    Image(
                        bitmap = qr.asImageBitmap(),
                        contentDescription = "QR code linking to this product",
                        modifier = Modifier.size(220.dp),
                    )
                } else {
                    // Initial async frame (or generation failure): keep the exact
                    // 220dp footprint — never a 0-size → 220dp layout jump.
                    Box(Modifier.size(220.dp))
                }
                Spacer(Modifier.height(10.dp))
                Text(
                    "Scan to open this product on Zylod",
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("Done", color = MaterialTheme.colorScheme.primary) }
        },
        shape = RoundedCornerShape(14.dp),
    )
}

private const val QR_SIZE = 420

/** qrcode.react port — zxing QRCodeWriter → ARGB bitmap. Pure black-on-white
 *  modules are required for scannability (not a theme choice). t216: the
 *  module matrix is written through ONE setPixels call — the former per-pixel
 *  setPixel loop (420² ≈ 176k JNI calls) ran on the main thread while the
 *  dialog composed. */
private fun generateQrBitmap(content: String, size: Int): Bitmap? = try {
    val matrix = QRCodeWriter().encode(
        content,
        BarcodeFormat.QR_CODE,
        size,
        size,
        mapOf(EncodeHintType.MARGIN to 0),
    )
    val pixels = IntArray(size * size)
    for (x in 0 until size) {
        for (y in 0 until size) {
            pixels[y * size + x] = if (matrix.get(x, y)) BitmapColor.BLACK else BitmapColor.WHITE
        }
    }
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    bitmap.setPixels(pixels, 0, size, 0, 0, size, size)
    bitmap
} catch (_: Exception) {
    null
}

private fun resolveImageUrl(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    if (raw.startsWith("http")) return raw
    // Relative server paths resolve against the cached base (spec §6.5).
    val base = ServerConfig.cached(com.zylod.wholesale.ZylodApp.instance) ?: return null
    return base.trimEnd('/') + raw
}

// t277-1d: private locale-unstable copy removed — the shared Locale.US-pinned
// formatter (ui/wallet/WalletFormat.kt) is imported above; on bn/ar devices
// the old copy rendered Bengali/Arabic-Indic digits while checkout/wallet
// rendered Latin digits — mixed digit systems inside one purchase flow.

private fun compact(count: Long): String =
    if (count >= 1000) String.format(Locale.US, "%.1fk", count / 1000.0) else count.toString()
