package com.zylod.wholesale.ui.pdp

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.AddCartRequest
import com.zylod.wholesale.data.api.PriceTierDto
import com.zylod.wholesale.data.api.ProductDetailApi
import com.zylod.wholesale.data.api.ProductDetailDto
import com.zylod.wholesale.data.api.ProductQaAskRequest
import com.zylod.wholesale.data.api.ProductQaItemDto
import com.zylod.wholesale.data.api.ProductVariantDto
import com.zylod.wholesale.data.api.RecentlyViewedRecordBody
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.SpecificationsDto
import com.zylod.wholesale.data.api.WishlistAddRequest
import com.zylod.wholesale.data.api.apiQty
import com.zylod.wholesale.data.api.CartItemData
import com.zylod.wholesale.data.api.adjustedWholesaleQuantity
import com.zylod.wholesale.data.api.coveringPriceTier
import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.normalizedQuantityInput
import com.zylod.wholesale.data.api.parseWholesaleQuantity
import com.zylod.wholesale.data.api.purchaseIssue
import com.zylod.wholesale.data.api.purchaseStep
import com.zylod.wholesale.data.api.purchaseStock
import com.zylod.wholesale.data.api.selectedVariant
import com.zylod.wholesale.data.api.toCartItemData
import com.zylod.wholesale.data.api.wholesaleQuantityCap
import com.zylod.wholesale.data.api.wholesaleUnitPrice
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonPrimitive
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.cart.CartStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.decodeFromString

/**
 * Product detail VM — GET /api/products/{id} (+ optional /specifications),
 * wishlist toggle via /api/wishlist, add-to-cart through CartStore + POST
 * /api/cart when authenticated. Buy Now places NO inline order: the t190
 * server contract makes /api/orders/create-direct REQUIRE a buyer-owned
 * shippingAddressId (400 otherwise), so authed buyers are routed to the
 * WebView buy-now flow (auth + shipping address + payment enforced there) —
 * exactly the web PDP's handleBuyNow split (product-detail-page.tsx:621-631).
 */
data class PdpUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val serverUrl: String = "",
    val staleListing: Boolean = false,
    val checkingListing: Boolean = false,
    val product: ProductDetailDto? = null,
    val specifications: Map<String, String> = emptyMap(),
    val quantityInput: String = "1",
    val selectedVariantId: String? = null,
    val wishlisted: Boolean = false,
    val addingToCart: Boolean = false,
    val justAdded: Boolean = false,
    val toast: String? = null,
    val authed: Boolean = false,
    val wishlistNeedsLogin: Boolean = false,
    /** t201: dedicated CART sign-in flag — guest add-to-cart/buy-now taps
     * route the screen to the NATIVE login screen (t214: the wall is a route,
     * not a toast). */
    val cartNeedsLogin: Boolean = false,
    /**
     * One-shot: [buyNow] validated and the screen should open the WebView
     * buy-now page (openPage("buy-now", "productId=…&quantity=…")) — consumed
     * by [consumeBuyNowRequested] BEFORE navigating so Back can never re-fire
     * it. Guest taps never raise it (they hit the login wall instead — t214:
     * the screen routes guests to the native login screen).
     */
    val buyNowRequested: Boolean = false,
    val buyNowQuery: String? = null,
    /** t209: the REAL product Q&A rail (public GET /api/products/{id}/qa). */
    val qa: List<ProductQaItemDto> = emptyList(),
    val qaLoading: Boolean = false,
    /** t209: in-flight ask POST (dialog button disabled while true). */
    val askingQuestion: Boolean = false,
    /** t209: guest tried to ask a question — one-shot sign-in nudge. */
    val qaNeedsLogin: Boolean = false,
) {
    val purchaseReady: Boolean get() = product != null && !loading && !checkingListing && !staleListing && error == null
    val quantity: Double? get() = parseWholesaleQuantity(quantityInput)
}

/** Only a temporary failure can leave an existing draft on screen. A
 * withdrawn/unavailable listing must lose its actions on both cold and warm opens. */
private fun ProductDetailDto.matchesListingKey(key: String) = id == key || (!slug.isNullOrBlank() && slug == key)

internal fun PdpUiState.refreshFailed(productId: String, status: Int?): PdpUiState {
    val unavailable = status == 404 || status == 410
    val temporary = status == null || status == 408 || status == 429 || status in 500..599
    return if (!unavailable && temporary && product?.matchesListingKey(productId) == true) {
        copy(loading = false, error = null, staleListing = true, checkingListing = false, qaLoading = false,
            buyNowRequested = false, buyNowQuery = null)
    } else PdpUiState(loading = false, authed = authed, qaLoading = false,
        error = if (unavailable) "This listing is no longer available." else "Could not verify this listing. Check your connection and retry.")
}

class ProductDetailViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(PdpUiState())
    val state: StateFlow<PdpUiState> = _state

    private var loadJob: kotlinx.coroutines.Job? = null
    private var api: ProductDetailApi? = null
    private var baseUrl: String? = null

    private suspend fun client(): ProductDetailApi {
        val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
        return api ?: ApiClient.productDetailApi(base).also { api = it }
    }

    fun load(productId: String, initialVariantId: String? = null) {
        loadJob?.cancel()
        if (productId.isBlank()) {
            _state.value = PdpUiState(loading = false, error = "Product not found")
            return
        }
        // t216: re-entering the PDP for the product ALREADY in the VM (Back
        // from the login wall / buy-now WebView — the VM survives on the saved
        // back stack) re-ran the full load with loading=true and blanked the
        // screen behind a spinner on every return. A same-product reload now
        // refreshes silently and keeps the user's quantity/variant; a
        // DIFFERENT product (or the first load) keeps the honest spinner.
        val alreadyLoaded = _state.value.product?.matchesListingKey(productId) == true
        _state.update { prior ->
            val baseState = if (alreadyLoaded) prior else PdpUiState()
            baseState.copy(
                loading = !alreadyLoaded,
                checkingListing = true,
                error = null,
                authed = SessionManager.token() != null,
                qa = emptyList(),
                qaLoading = true,
            )
        }
        loadJob = viewModelScope.launch {
            try {
                val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
                val client = client()
                val productResponse = client.product(productId)
                if (!productResponse.isSuccessful) {
                    _state.update { it.refreshFailed(productId, productResponse.code()) }
                    return@launch
                }
                val product = productResponse.body()?.takeIf { it.success }?.data
                if (product == null || !product.matchesListingKey(productId)) {
                    _state.update { it.refreshFailed(productId, 400) }
                    return@launch
                }
                _state.update {
                    it.copy(
                        loading = false,
                        serverUrl = base,
                        staleListing = false,
                        checkingListing = false,
                        product = product,
                        // t216: a same-product silent refresh must not reset
                        // the stepper/variant the user already chose (Back
                        // from login/buy-now used to snap both back to MOQ).
                        quantityInput = if (alreadyLoaded) it.quantityInput else exactQuantityText(product.moq),
                        // An exact scanned variant follows the PDP only if
                        // that ID is still offered by the freshly read product.
                        // A parent scan never guesses one of its variants, and
                        // a removed SKU requires a fresh explicit choice.
                        selectedVariantId = (if (alreadyLoaded) it.selectedVariantId else initialVariantId)
                            ?.takeIf { id -> product.selectedVariant(id) != null },
                        toast = if (!alreadyLoaded && initialVariantId != null && product.selectedVariant(initialVariantId) == null)
                            "The scanned variant is no longer offered. Choose an available variant." else it.toast,
                    )
                }
                // Optional sub-fetch: specifications (mobile PDP L83-95).
                try {
                    val specResponse = client.specifications(product.id)
                    val spec = specResponse.body()?.takeIf { it.success }?.data
                    _state.update { s ->
                        s.copy(specifications = flattenSpecifications(spec))
                    }
                } catch (ce: CancellationException) { throw ce } catch (_: Exception) {
                    // specs optional
                }
                // t282 — THE recently-viewed recording (single fire — the
                // t297 dedup: recordView() below was a byte-identical twin
                // of recordRecentlyViewed() and load() called BOTH, POSTing
                // every view twice; the t282-documented one stays).
                // Web parity: product-detail-page.tsx:316 fires POST
                // /api/products/recently-viewed fire-and-forget on every PDP
                // view; guests 401 by design (the route's documented
                // no-second-source-of-truth doctrine) and leave no history.
                // t209: the REAL Q&A rail (was a declared native gap —
                // "Q&A isn't available in the app yet" — while the public
                // GET existed server-side all along). Failure degrades to the
                // honest empty state, same policy as the specs sub-fetch.
                try {
                    val qaResponse = client.qa(product.id)
                    val qa = qaResponse.body()?.takeIf { it.success }?.data
                    _state.update { s -> s.copy(qa = qa.orEmpty(), qaLoading = false) }
                } catch (ce: CancellationException) { throw ce } catch (_: Exception) {
                    _state.update { s -> s.copy(qaLoading = false) }
                }
                if (SessionManager.token() != null) {
                    checkWishlist(client, product.id)
                    // t282: the recently-viewed circuit — the web PDP's
                    // fire-and-forget POST (product-detail-page.tsx:316,
                    // mobile-product-detail-page.tsx:231). A failure never
                    // disturbs the product screen (the same best-effort
                    // policy as the specs/QA sub-fetches above).
                    recordRecentlyViewed(product.id)
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                _state.update { it.refreshFailed(productId, null) }
            }
        }
    }

    private fun flattenSpecifications(spec: SpecificationsDto?): Map<String, String> {
        if (spec == null) return emptyMap()
        val flat = LinkedHashMap<String, String>()
        for ((_, items) in spec.groupedSpecifications) {
            for (item in items) {
                val name = item.specName ?: continue
                val value = item.specValue ?: continue
                flat[name] = value
            }
        }
        return flat
    }

    private suspend fun checkWishlist(client: ProductDetailApi, productId: String) {
        try {
            // WishlistApi lives on the same retrofit; build through ApiClient.
            val response = ApiClient.wishlistApi(baseUrl ?: return).list(limit = 50)
            val wished = response.body()?.data?.any { it.productId == productId || it.product?.id == productId } ?: false
            _state.update { it.copy(wishlisted = wished) }
        } catch (ce: CancellationException) { throw ce } catch (_: Exception) {
            // membership probe is best-effort
        }
    }

    /**
     * t282 — record this PDP view in the buyer's browsingHistory
     * (POST api/products/recently-viewed { productId }, 201 upsert on
     * buyerId+productId; re-visits bump viewedAt server-side). Strictly
     * fire-and-forget: guests never call it (the route is 401 by design),
     * and any failure is swallowed — the recently-viewed rail heals itself
     * on the next successful view, like the web's fetch().catch(() => {}). 
     */
    private fun recordRecentlyViewed(productId: String) {
        viewModelScope.launch {
            try {
                val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
                ApiClient.recentlyViewedApi(base).record(
                    RecentlyViewedRecordBody(productId = productId),
                )
            } catch (ce: CancellationException) {
                throw ce
            } catch (_: Exception) {
                // view recording is best-effort — never a PDP failure
            }
        }
    }

    fun setQuantityInput(raw: String) {
        // Preserve partial input and display an explicit validation error.
        // The parsed order quantity is never silently rounded or coerced.
        _state.update { it.copy(quantityInput = normalizedQuantityInput(raw).take(32)) }
    }

    fun adjustQuantity(delta: Int) {
        val state = _state.value
        val product = state.product ?: return
        val cap = wholesaleQuantityCap(product.purchaseStock(state.selectedVariantId), product.maxOrderQty)
        setQuantityInput(adjustedWholesaleQuantity(state.quantityInput, product.moq, cap, product.purchaseStep(state.selectedVariantId), delta))
    }

    fun selectVariant(variantId: String?) {
        val product = _state.value.product ?: return
        if (variantId != null && product.selectedVariant(variantId) == null) return
        _state.update { it.copy(selectedVariantId = variantId) }
    }

    fun consumeToast() { _state.update { it.copy(toast = null) } }

    /** Consume an already validated, exact purchase handoff, never recompute it from changing UI. */
    fun consumeBuyNowRequested() { _state.update { it.copy(buyNowRequested = false, buyNowQuery = null) } }

    fun selectedVariant(): ProductVariantDto? = _state.value.product?.selectedVariant(_state.value.selectedVariantId)

    fun activeTier(): PriceTierDto? {
        val state = _state.value
        val product = state.product ?: return null
        val quantity = state.quantity ?: return null
        if (selectedVariant()?.priceOverride != null) return null
        return coveringPriceTier(product.priceTiers, quantity)
    }

    fun applicablePrice(): Double? {
        val state = _state.value
        val product = state.product ?: return null
        val quantity = state.quantity ?: return null
        if (product.purchaseIssue(state.quantityInput, state.selectedVariantId) != null) return null
        return wholesaleUnitPrice(product.basePrice, selectedVariant()?.priceOverride, product.priceTiers, quantity)
            .takeIf { it.isFinite() && it > 0 }
    }

    fun toggleWishlist() {
        val product = _state.value.product ?: return
        if (SessionManager.token() == null) {
            _state.update { it.copy(wishlistNeedsLogin = true) }
            return
        }
        val nextState = !_state.value.wishlisted
        _state.update { it.copy(wishlisted = nextState) }
        viewModelScope.launch {
            try {
                val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
                val response = if (nextState) {
                    ApiClient.wishlistApi(base).add(WishlistAddRequest(productId = product.id))
                } else {
                    ApiClient.wishlistApi(base).remove(productId = product.id)
                }
                if (!response.isSuccessful) {
                    _state.update { it.copy(wishlisted = !nextState, toast = "Could not update wishlist") }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                _state.update { it.copy(wishlisted = !nextState, toast = "Could not update wishlist") }
            }
        }
    }

    fun consumeWishlistNeedsLogin() {
        _state.update { it.copy(wishlistNeedsLogin = false) }
    }

    fun consumeQaNeedsLogin() {
        _state.update { it.copy(qaNeedsLogin = false) }
    }

    /**
     * t209: ask — POST /api/products/{id}/qa {question} (5..500). Guest → the
     * one-shot qaNeedsLogin flag (t214: the screen routes guests to the
     * native login screen). Success re-pulls the
     * authoritative list (the POST echo carries no asker display name).
     */
    fun askQuestion(rawQuestion: String) {
        val product = _state.value.product ?: return
        val question = rawQuestion.trim()
        if (question.length < 5) {
            _state.update { it.copy(toast = "Your question must be at least 5 characters") }
            return
        }
        if (SessionManager.token() == null) {
            _state.update { it.copy(qaNeedsLogin = true) }
            return
        }
        // t280 4-a#6: entry guard — one Q&A post in flight.
        if (_state.value.askingQuestion) return
        viewModelScope.launch {
            _state.update { it.copy(askingQuestion = true) }
            try {
                val response = client().askQuestion(product.id, ProductQaAskRequest(question = question))
                if (!response.isSuccessful) {
                    val err = com.zylod.wholesale.data.api.parseErrorBody(response.errorBody())
                    _state.update {
                        it.copy(askingQuestion = false, toast = err.error ?: "Could not post your question")
                    }
                    return@launch
                }
                if (response.body()?.takeIf { it.success } == null) {
                    _state.update { it.copy(askingQuestion = false, toast = "Could not post your question") }
                    return@launch
                }
                try {
                    val refreshed = client().qa(product.id).body()?.takeIf { it.success }?.data
                    _state.update {
                        it.copy(
                            askingQuestion = false,
                            qa = refreshed.orEmpty(),
                            toast = "Question posted — the supplier has been notified",
                        )
                    }
                } catch (_: Exception) {
                    _state.update {
                        it.copy(askingQuestion = false, toast = "Question posted — the supplier has been notified")
                    }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                _state.update {
                    it.copy(askingQuestion = false, toast = "Network error — your question was not posted")
                }
            }
        }
    }

    fun consumeCartNeedsLogin() {
        _state.update { it.copy(cartNeedsLogin = false) }
    }

    /** Confirm the additive server write before adopting any local cart row.
     * A rejected or unconfirmed request never creates a pending duplicate.
     */
    fun addToCart() {
        val state = _state.value
        val product = state.product ?: return
        if (state.addingToCart || !state.purchaseReady) return
        val startToken = SessionManager.token()
        if (startToken == null) {
            _state.update { it.copy(cartNeedsLogin = true, toast = "Sign in to add products to your cart") }
            return
        }
        val issue = product.purchaseIssue(state.quantityInput, state.selectedVariantId)
        if (issue != null) {
            _state.update { it.copy(toast = issue) }
            return
        }
        val quantity = state.quantity ?: return
        val variant = product.selectedVariant(state.selectedVariantId)
        val unitPrice = wholesaleUnitPrice(product.basePrice, variant?.priceOverride, product.priceTiers, quantity)
        if (!unitPrice.isFinite() || unitPrice <= 0) {
            _state.update { it.copy(toast = "This selection has no valid price") }
            return
        }
        val mergeKeyValue = product.id + "::" + (variant?.id ?: "null")
        if (!CartStore.serverAddInFlight.add(mergeKeyValue)) {
            _state.update { it.copy(toast = "This cart line is already syncing") }
            return
        }
        val buyerId = currentBuyerId()
        fun sameAccount(): Boolean {
            val token = SessionManager.token() ?: return false
            return if (buyerId != null) currentBuyerId() == buyerId else token == startToken
        }
        _state.update { it.copy(addingToCart = true, justAdded = false) }
        viewModelScope.launch {
            try {
                val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
                val cartApi = ApiClient.cartApi(base)
                val response = cartApi.addItem(AddCartRequest(
                    buyerId = buyerId, productId = product.id, variantId = variant?.id,
                    quantity = quantity, supplierId = product.supplier?.id.orEmpty(),
                ))
                val envelope = response.body()
                if (!response.isSuccessful || envelope?.success != true) {
                    val err = com.zylod.wholesale.data.api.parseErrorBody(response.errorBody())
                    _state.update { it.copy(toast = err.error ?: envelope?.error ?: "Cart addition was not accepted") }
                    return@launch
                }
                if (!sameAccount()) return@launch
                // The accepted POST is additive and returns the new TOTAL and
                // real cartItem id — not a guessed local line or the delta.
                val data = envelope.data as? JsonObject
                val storedId = (data?.get("id") as? JsonPrimitive)?.contentOrNull
                val storedQty = (data?.get("quantity") as? JsonPrimitive)?.doubleOrNull
                if (!storedId.isNullOrBlank() && storedQty != null && storedQty.isFinite() && storedQty > 0) {
                    val pricedUnit = wholesaleUnitPrice(product.basePrice, variant?.priceOverride, product.priceTiers, storedQty)
                    CartStore.upsertServerLine(CartItemData(
                        id = storedId, productId = product.id, productName = product.name,
                        productSlug = product.slug.orEmpty(), productImage = product.thumbnailUrl ?: product.galleryImages.firstOrNull(),
                        variantId = variant?.id, variantName = variant?.variantName, variantValue = variant?.variantValue,
                        variantSku = com.zylod.wholesale.data.api.recordedSku(variant?.skuWire),
                        variantIdentityAvailable = variant == null || com.zylod.wholesale.data.api.validRecordedVariantIdentity(variant.variantName, variant.variantValue, variant.skuWire),
                        quantity = storedQty, unitPrice = pricedUnit, totalPrice = pricedUnit * storedQty,
                        moq = product.moq, maxOrderQty = product.maxOrderQty, supplierId = product.supplier?.id.orEmpty(),
                        supplierName = product.supplier?.companyName.orEmpty(), supplierSlug = product.supplier?.slug.orEmpty(),
                        unit = product.unit.orEmpty(), priceTiers = product.priceTiers, weightKg = product.weightKg,
                        bundleSize = product.bundleSize, baseUnitPrice = product.basePrice,
                        variantUnitPrice = variant?.priceOverride, stockQuantity = product.purchaseStock(variant?.id),
                    ))
                }
                // Read back the server's authoritative unit/total, including
                // the actual merged variant line. A transient GET failure does
                // not turn a documented POST receipt into a pending add.
                val confirmed = try {
                    val cart = cartApi.getCart().body()?.takeIf { it.success }?.data
                    cart?.suppliers?.flatMap { supplier ->
                        supplier.items.mapNotNull { it.toCartItemData(supplier.supplierName.orEmpty()) }
                    }?.firstOrNull { it.mergeKey == mergeKeyValue }
                } catch (ce: CancellationException) {
                    throw ce
                } catch (_: Exception) { null }
                if (!sameAccount()) return@launch
                if (confirmed != null) CartStore.upsertServerLine(confirmed)
                val identifiable = confirmed != null || (!storedId.isNullOrBlank() && storedQty != null && storedQty > 0)
                _state.update { it.copy(justAdded = identifiable, toast = if (identifiable) "Added to cart — " + product.name else "Cart accepted the request. Open your cart to confirm the quantity.") }
                if (identifiable) viewModelScope.launch {
                    kotlinx.coroutines.delay(2000)
                    _state.update { it.copy(justAdded = false) }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (_: Exception) {
                // An additive POST may have reached the server before a
                // connection failed. Never silently replay it or claim failure.
                _state.update { it.copy(toast = "Could not confirm the cart addition. Check your cart before trying again.") }
            } finally {
                CartStore.serverAddInFlight.remove(mergeKeyValue)
                _state.update { it.copy(addingToCart = false) }
            }
        }
    }

    private fun currentBuyerId(): String? = SessionManager.userJson()?.let { raw ->
        runCatching { ApiClient.json.decodeFromString(com.zylod.wholesale.data.api.UserProfileSeed.serializer(), raw).id }.getOrNull()
    }

    /**
     * Buy Now — validation only, NO order placement. The old one-click handler
     * POSTed /api/orders/create-direct with paymentMethod 'cod' and no
     * shippingAddressId — a real order with no login wall, no shipping address
     * and no payment step; the t190 server contract now REQUIRES a
     * buyer-owned shippingAddressId and rejects that body with 400.
     *
     * Guest → the login wall: [PdpUiState.cartNeedsLogin] routes the screen
     * to the NATIVE login screen (t214 — web forced-login parity; the old
     * snackbar-only nudge made Buy Now look like a silent no-op) and the
     * toast mirrors the SPA buy-now wall copy. Authed →
     * raises [PdpUiState.buyNowRequested]; the screen routes to the WebView
     * buy-now page (openPage("buy-now", …) → RouteOwnership.resolve →
     * Destination.Web, since "buy-now" is not in the native ownership set),
     * which enforces the buyer session, a real shipping address and payment —
     * web handleBuyNow parity (product-detail-page.tsx:621-631).
     */
    fun buyNow() {
        val state = _state.value
        if (!state.purchaseReady) return
        val product = state.product ?: return
        if (SessionManager.token() == null) {
            _state.update { it.copy(cartNeedsLogin = true, toast = "Sign in required — You need a buyer account to place an order.") }
            return
        }
        val issue = product.purchaseIssue(state.quantityInput, state.selectedVariantId)
        if (issue != null) {
            _state.update { it.copy(toast = issue) }
            return
        }
        val quantity = state.quantity ?: return
        val variant = product.selectedVariant(state.selectedVariantId)
        val price = wholesaleUnitPrice(product.basePrice, variant?.priceOverride, product.priceTiers, quantity)
        if (!price.isFinite() || price <= 0) {
            _state.update { it.copy(toast = "This selection has no valid price") }
            return
        }
        val query = "productId=" + product.id + "&quantity=" + exactQuantityText(quantity) +
            (variant?.let { "&variantId=" + it.id } ?: "")
        _state.update { it.copy(buyNowRequested = true, buyNowQuery = query) }
    }
}
