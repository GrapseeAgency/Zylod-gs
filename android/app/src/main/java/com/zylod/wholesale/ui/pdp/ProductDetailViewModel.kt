package com.zylod.wholesale.ui.pdp

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.PriceTierDto
import com.zylod.wholesale.data.api.ProductDetailApi
import com.zylod.wholesale.data.api.ProductDetailDto
import com.zylod.wholesale.data.api.NativeSampleFilingApi
import com.zylod.wholesale.data.api.NativePdpCartApi
import com.zylod.wholesale.data.api.PdpCartAttempt
import com.zylod.wholesale.data.api.PdpCartLine
import com.zylod.wholesale.data.api.PdpCartRequest
import com.zylod.wholesale.data.api.PdpCartReviewChange
import com.zylod.wholesale.data.api.checkedResult
import com.zylod.wholesale.data.api.reviewedPdpLine
import com.zylod.wholesale.data.api.sameReview
import com.zylod.wholesale.data.api.wireText
import com.zylod.wholesale.data.api.ProductQaAskRequest
import com.zylod.wholesale.data.api.ProductQaItemDto
import com.zylod.wholesale.data.api.ProductVariantDto
import com.zylod.wholesale.data.api.RecentlyViewedRecordBody
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.SpecificationsDto
import com.zylod.wholesale.data.api.WishlistAddRequest
import com.zylod.wholesale.data.api.apiQty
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
import java.util.UUID

/**
 * Product detail VM — GET /api/products/{id} (+ optional /specifications),
 * wishlist toggle via /api/wishlist, durable exact reviewed add using
 * POST /api/cart/bulk, and fresh server CartStore projection when authenticated. Buy Now places NO inline order: the t190
 * server contract makes /api/orders/create-direct REQUIRE a buyer-owned
 * shippingAddressId (400 otherwise), so authed buyers are routed to the
 * native buy-now flow (account, reviewed address and payment enforced there) —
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
    val qaUnavailable:Boolean = false,
    val specsLoading:Boolean = false,
    val specsUnavailable:Boolean = false,
    /** t209: in-flight ask POST (dialog button disabled while true). */
    val askingQuestion: Boolean = false,
    /** t209: guest tried to ask a question — one-shot sign-in nudge. */
    val qaNeedsLogin: Boolean = false,
    val catalogWire: JsonObject? = null,
    val cartRecoveryChecking: Boolean = false,
    val pendingCartAttempt: PdpCartAttempt? = null,
    val cartNotFound: Boolean = false,
    val cartJournalError: Boolean = false,
    val pendingCompanionAnchor: String? = null,
    val pendingCompanionRoute:String?=null,
    val cartReceiptId: String? = null,
    val reviewChange: PdpCartReviewChange? = null,
) {
    val purchaseReady: Boolean get() = product != null && !loading && !checkingListing && !staleListing && error == null
    val quantity: Double? get() = parseWholesaleQuantity(quantityInput)
    val purchaseActionsReady:Boolean get() = purchaseReady && !cartRecoveryChecking && pendingCartAttempt==null &&
        !cartJournalError && pendingCompanionAnchor==null && reviewChange==null && product?.currency=="BDT" &&
        product?.bundleSize?.let{it.isFinite()&&it>=1}!=false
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
    private val cartJournal=PdpCartJournal(appContext)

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
                qa = if(alreadyLoaded)prior.qa else emptyList(),
                qaLoading = true,
                qaUnavailable = false,
                specsLoading = true,
                specsUnavailable = false,
                cartRecoveryChecking = SessionManager.token()!=null,
                cartNotFound = false,
                cartJournalError = false,
                pendingCompanionAnchor = null,
                pendingCompanionRoute = null,
                cartReceiptId = null,
            )
        }
        loadJob = viewModelScope.launch {
            try {
                val base = baseUrl ?: ServerConfig.resolve(appContext).also { baseUrl = it }
                val client = client()
                val scope=pdpCartScope(base)
                var journalError=false
                val pending=if(scope!=null)try{cartJournal.stored(scope)}catch(e:CancellationException){throw e}
                    catch(_:Exception){journalError=true;null}else null
                val companion=if(scope!=null)try{CompanionCartJournal(appContext).stored(scope)}catch(e:CancellationException){throw e}
                    catch(_:Exception){journalError=true;null}else null
                if(scope!=null && !pdpCartScopeCurrent(appContext,scope)){
                    _state.value=PdpUiState(loading=false,error="Your account changed. Reopen this listing.")
                    return@launch
                }
                _state.update{it.copy(cartRecoveryChecking=false,pendingCartAttempt=pending,cartJournalError=journalError,pendingCompanionAnchor=companion?.anchorId,pendingCompanionRoute=companion?.let{if(it.owner=="quick-order")"quick-order" else "frequently-bought-together"})}
                // One public response supplies both UI DTO and exact reviewed
                // commercial identity. Never silently mix different snapshots.
                val productResponse=ApiClient.retrofit(base).create(NativeSampleFilingApi::class.java).listing(productId)
                val raw=productResponse.body()?.takeIf{productResponse.isSuccessful && it.success}?.data
                val product=raw?.let{wire->runCatching{ApiClient.json.decodeFromJsonElement(ProductDetailDto.serializer(),wire)}.getOrNull()}
                if(product==null || !product.matchesListingKey(productId)) {
                    _state.update { prior->prior.refreshFailed(productId,if(!productResponse.isSuccessful)productResponse.code() else 400)
                        .copy(pendingCartAttempt=prior.pendingCartAttempt,cartRecoveryChecking=false,cartJournalError=prior.cartJournalError,serverUrl=base) }
                    return@launch
                }
                _state.update {
                    val selected=(if(alreadyLoaded)it.selectedVariantId else initialVariantId)?.takeIf{id->product.selectedVariant(id)!=null}
                    val input=if(alreadyLoaded)it.quantityInput else exactQuantityText(product.moq)
                    val before=if(alreadyLoaded)it.product?.let{p->reviewedPdpLine(p,it.catalogWire,it.quantityInput,it.selectedVariantId)}else null
                    val after=reviewedPdpLine(product,raw,input,selected)
                    val changed=before?.takeIf{after==null || !it.sameReview(after)}?.let{PdpCartReviewChange(it,after)}
                    it.copy(
                        catalogWire = raw,
                        reviewChange = changed ?: it.reviewChange,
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
                    val spec = specResponse.body()?.takeIf { specResponse.isSuccessful && it.success }?.data
                    _state.update { st ->
                        st.copy(specifications = spec?.let(::flattenSpecifications) ?: st.specifications,
                            specsLoading=false,specsUnavailable=spec==null)
                    }
                } catch (ce: CancellationException) { throw ce } catch (_: Exception) {
                    _state.update{it.copy(specsLoading=false,specsUnavailable=true)}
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
                    val qa = qaResponse.body()?.takeIf { qaResponse.isSuccessful && it.success }?.data
                    _state.update { st -> st.copy(qa = qa ?: st.qa, qaLoading = false,qaUnavailable=qa==null) }
                } catch (ce: CancellationException) { throw ce } catch (_: Exception) {
                    _state.update { st -> st.copy(qaLoading=false,qaUnavailable=true) }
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
                _state.update { prior->prior.refreshFailed(productId,null).copy(
                    pendingCartAttempt=prior.pendingCartAttempt,cartRecoveryChecking=false,cartJournalError=prior.cartJournalError,serverUrl=prior.serverUrl) }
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
        if (product.currency!="BDT" || product.bundleSize?.let{!it.isFinite()||it<1}==true ||
            product.purchaseIssue(state.quantityInput, state.selectedVariantId) != null) return null
        return wholesaleUnitPrice(product.basePrice, selectedVariant()?.priceOverride, product.priceTiers, quantity)
            .takeIf { it.isFinite() && it > 0 }
    }

    fun canPurchaseReviewed():Boolean {
        val st=_state.value;val product=st.product?:return false
        return st.purchaseActionsReady && reviewedPdpLine(product,st.catalogWire,st.quantityInput,st.selectedVariantId)!=null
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
                            qa = refreshed ?: it.qa,
                            qaUnavailable = refreshed == null,
                            toast = "Question posted",
                        )
                    }
                } catch (_: Exception) {
                    _state.update {
                        it.copy(askingQuestion = false, qaUnavailable=true, toast = "Question posted")
                    }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                _state.update {
                    it.copy(askingQuestion = false, toast = "Could not confirm the question. Refresh before trying again.")
                }
            }
        }
    }

    fun consumeCartNeedsLogin() {
        _state.update { it.copy(cartNeedsLogin = false) }
    }

    /** One explicit native add uses the existing authoritative reviewed bulk
     * contract. Persist before dispatch; only an exact receipt clears it. */
    fun addToCart() {
        val st=_state.value;val product=st.product?:return
        if(st.addingToCart || !st.purchaseActionsReady)return
        if(SessionManager.token()==null){
            _state.update{it.copy(cartNeedsLogin=true,toast="Sign in to add products to your cart")};return
        }
        val base=baseUrl ?: return
        val scope=pdpCartScope(base)
        if(scope==null){_state.update{it.copy(toast="Sign in with a buyer account to add products.")};return}
        val line=reviewedPdpLine(product,st.catalogWire,st.quantityInput,st.selectedVariantId)
        if(line==null){_state.update{it.copy(toast="Review the current exact product, option and price before adding.")};return}
        runCartAction(scope,PdpCartAttempt(UUID.randomUUID().toString(),line),recoverOnly=false,retryOriginal=false)
    }

    fun recoverCart() {
        val st=_state.value;val attempt=st.pendingCartAttempt?:return
        val base=baseUrl ?: st.serverUrl.takeIf(String::isNotBlank) ?:return
        val scope=pdpCartScope(base) ?:return
        runCartAction(scope,attempt,recoverOnly=true,retryOriginal=true)
    }

    /** Only after an explicit read-only "filing not found" may the person
     * retry the identical key and frozen terms. Never automatically re-add. */
    fun retryOriginalCart() {
        val st=_state.value;val attempt=st.pendingCartAttempt?:return
        if(!st.cartNotFound)return
        val base=baseUrl ?: st.serverUrl.takeIf(String::isNotBlank) ?:return
        val scope=pdpCartScope(base) ?:return
        runCartAction(scope,attempt,recoverOnly=false,retryOriginal=true)
    }

    fun acknowledgeReviewChange(){_state.update{it.copy(reviewChange=null)}}

    private fun runCartAction(scope:PdpCartScope,proposed:PdpCartAttempt,recoverOnly:Boolean,retryOriginal:Boolean) {
        if(_state.value.addingToCart || !pdpCartScopeCurrent(appContext,scope))return
        val mergeKey=proposed.line.productId+"::"+(proposed.line.variantId?:"null")
        if(!CartStore.serverAddInFlight.add(mergeKey)){_state.update{it.copy(toast="This cart line is already syncing.")};return}
        _state.update{it.copy(addingToCart=true,justAdded=false,cartNotFound=false)}
        viewModelScope.launch {
            try{
                // An existing journal entry is never overwritten by a new tap.
                val known=if(retryOriginal)cartJournal.stored(scope) else cartJournal.reserve(scope,proposed)
                if(!pdpCartScopeCurrent(appContext,scope))return@launch
                if(known==null || known.key!=proposed.key){
                    _state.update{it.copy(pendingCartAttempt=known,toast="Check the original cart addition first.")}
                    return@launch
                }
                _state.update{it.copy(pendingCartAttempt=known)}
                val service=ApiClient.retrofit(scope.base).create(NativePdpCartApi::class.java)
                val response=service.submit(known.key,PdpCartRequest(listOf(known.line),recoverOnly=if(recoverOnly)true else null))
                if(!pdpCartScopeCurrent(appContext,scope))return@launch
                if(!response.isSuccessful) {
                    val error=com.zylod.wholesale.data.api.parseErrorBody(response.errorBody())
                    val absent=recoverOnly && response.code()==409 && error.code=="bulk_cart_filing_not_found"
                    _state.update{it.copy(cartNotFound=absent,toast=if(absent) "No original cart action was recorded. Retry only this exact action if you still want it." else "Could not confirm the original cart action. Check its receipt before trying again.")}
                    return@launch
                }
                val reply=response.body()
                val result=reply?.checkedResult(known)
                val receipt=reply?.filingReceipt
                if(result==null||receipt==null){_state.update{it.copy(toast="No verified cart receipt. Recover this original action.")};return@launch}
                val record=RecordedCartAction(receipt,known.line,result,reply?.replayed==true)
                val receiptStore=CartAddReceiptStore(appContext)
                // Do not lose the only recoverable key if local receipt
                // persistence failed after a verified server response.
                if(!receiptStore.record(scope,record)){
                    _state.update{it.copy(toast="Could not retain the receipt. Check the original cart action.")};return@launch
                }
                val cleared=cartJournal.clear(scope,known.key)
                if(!pdpCartScopeCurrent(appContext,scope))return@launch
                _state.update{it.copy(pendingCartAttempt=if(cleared)null else known,cartReceiptId=receipt.id)}
                if(result.status=="rejected"){
                    // Recorded rejection creates no line. Price/pack/option
                    // change requires an actual fresh listing and new review.
                    val changed=result.details?.wireText("code")=="cart_review_changed"
                    if(changed && _state.value.product?.id==known.line.productId && cleared){
                        refreshChangedReview(scope,known.line)
                    }else _state.update{it.copy(toast=result.reason ?: "Cart addition was not accepted.")}
                    return@launch
                }
                // Immutable receipt verifies the action, not current cart
                // pricing. Only an owned fresh GET may populate CartStore.
                val actual=try{
                    ApiClient.cartApi(scope.base).getCart().body()?.takeIf{it.success}?.data?.suppliers
                        ?.flatMap{supplier->supplier.items.mapNotNull{it.toCartItemData(supplier.supplierName.orEmpty())}}
                        ?.firstOrNull{it.mergeKey==mergeKey}
                }catch(e:CancellationException){throw e}catch(_:Exception){null}
                if(!pdpCartScopeCurrent(appContext,scope))return@launch
                if(actual!=null){
                    CartStore.upsertServerLine(actual,scope.storage)
                    // A historical result may refer to a removed/recreated
                    // line. Store the observed current ID separately; never
                    // rebrand it as returned by the original mutation.
                    try{receiptStore.record(scope,record.copy(observedCartItemId=actual.id))}
                    catch(e:CancellationException){throw e}catch(_:Exception){/* immutable initial receipt already stored */}
                }
                _state.update{it.copy(justAdded=true,toast=if(recoverOnly)
                    "Recovered the original cart action. Nothing added again."
                    else if(actual!=null)"Added to cart"
                    else "Cart addition recorded. Open your cart to refresh the current quantity.")}
                viewModelScope.launch{
                    kotlinx.coroutines.delay(2000)
                    _state.update{it.copy(justAdded=false)}
                }
            }catch(e:CancellationException){throw e}
            catch(_:Exception){
                if(pdpCartScopeCurrent(appContext,scope)){
                    // Transport/read failure is not proof that the write failed.
                    var journalError=false
                    val stored=try{cartJournal.stored(scope)}catch(e:CancellationException){throw e}
                        catch(_:Exception){journalError=true;null}
                    val companion=try{CompanionCartJournal(appContext).stored(scope)}catch(e:CancellationException){throw e}
                        catch(_:Exception){journalError=true;null}
                    _state.update{it.copy(pendingCartAttempt=stored,cartJournalError=journalError,pendingCompanionAnchor=companion?.anchorId,pendingCompanionRoute=companion?.let{if(it.owner=="quick-order")"quick-order" else "frequently-bought-together"},
                        toast=if(stored!=null)"Could not confirm the original cart action. Recover its receipt."
                        else "Could not prepare the cart action. Refresh before trying again.")}
                }
            }finally{
                CartStore.serverAddInFlight.remove(mergeKey)
                if(pdpCartScopeCurrent(appContext,scope))_state.update{it.copy(addingToCart=false)}
                else _state.value=PdpUiState(loading=false,error="Your account changed. Reopen this listing.")
            }
        }
    }

    private suspend fun refreshChangedReview(scope:PdpCartScope,old:PdpCartLine){
        val response=try{ApiClient.retrofit(scope.base).create(NativeSampleFilingApi::class.java).listing(old.productId)}
            catch(e:CancellationException){throw e}catch(_:Exception){null}
        if(!pdpCartScopeCurrent(appContext,scope))return
        val raw=response?.body()?.takeIf{response.isSuccessful&&it.success}?.data
        val product=raw?.let{runCatching{ApiClient.json.decodeFromJsonElement(ProductDetailDto.serializer(),it)}.getOrNull()}
            ?.takeIf{it.id==old.productId}
        if(product==null){
            _state.update{it.copy(staleListing=true,reviewChange=PdpCartReviewChange(old,null))}
            return
        }
        val variant=old.variantId?.takeIf{product.selectedVariant(it)!=null}
        val input=exactQuantityText(old.quantity)
        val current=reviewedPdpLine(product,raw,input,variant)
        _state.update{it.copy(product=product,catalogWire=raw,selectedVariantId=variant,quantityInput=input,
            staleListing=false,checkingListing=false,error=null,reviewChange=PdpCartReviewChange(old,current))}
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
        if (!state.purchaseActionsReady) return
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
        val line=reviewedPdpLine(product,state.catalogWire,state.quantityInput,state.selectedVariantId)
        val scope=baseUrl?.let(::pdpCartScope)
        if(line==null ||scope==null || !pdpCartScopeCurrent(appContext,scope)){
            _state.update{it.copy(toast="ক্রেতা অ্যাকাউন্ট ও পণ্যের বর্তমান শর্ত আবার যাচাই করুন।")};return
        }
        val handoff=com.zylod.wholesale.ui.direct.DirectHandoffs.put(com.zylod.wholesale.ui.checkout.checkoutAttemptScope(scope.base,scope.buyer),line)
        val query=com.zylod.wholesale.ui.direct.DirectEntry(product.id,variant?.id,exactQuantityText(quantity),handoff).query()
        _state.update { it.copy(buyNowRequested = true, buyNowQuery = query) }
    }
}
