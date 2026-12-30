package com.zylod.wholesale.ui.screens

import android.content.Context
import android.util.Log
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Forum
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Button
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.ProductDetailApi
import com.zylod.wholesale.data.api.ProductQaItemDto
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.apiQty
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.wallet.formatBdt
import com.zylod.wholesale.data.api.ProductDetailDto
import com.zylod.wholesale.data.api.ZylodApi
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.theme.zText
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.Retrofit
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Header
import retrofit2.http.Body
import java.util.UUID
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull
import retrofit2.http.Path
import retrofit2.http.Query
import kotlinx.coroutines.Job
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * t282 — NATIVE Kotlin screen for the SPA pageId "product-qa".
 *
 * The t233-era wrong-data body is GONE (it rendered GET api/products — a
 * generic catalog grid that had nothing to do with questions & answers).
 * This screen is the typed port of the REAL product-scoped Q&A browser
 * (src/components/pages/product-qa-page.tsx, source of truth GET
 * /api/products/[id]/qa — the public Task 93 rail):
 *
 *  - `productId` (or `id`) from the page query → the product's REAL
 *    questions (asker display name, real answers, real helpful counts)
 *    with the All / Answered / Unanswered filter derived from the answer
 *    field and the web's text filter;
 *  - no productId → the web's honest "no product selected" gate with a
 *    REAL product search picker (GET api/products?search=) — tap a result
 *    to browse its Q&A;
 *  - asking & answering live on the PDP rail (the write surface) — this
 *    screen deep-links there exactly like the web.
 */
data object ProductQaPageMeta : NativePageMeta() {
    override val pageId = "product-qa"
    override val title = "Product QA"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.CONTENT
    override val endpoint = "api/products/{id}/qa" // typed VM below owns the calls
    override val summary =
        "The real product Q&A browser: GET api/products/{id}/qa — questions with real " +
            "askers, answers and helpful counts, All/Answered/Unanswered filters, and a " +
            "product search picker when no product is in the query."
    override val tabHint = ""
    override val bullets = listOf(
        "Questions stream from the public GET api/products/{id}/qa (the PDP rail's own source).",
        "Asking/answering happen on the product page — this screen deep-links there (web parity).",
        "No product in the query → pick one with the live product search (no fabricated defaults).",
    )
    override val related = listOf(
        NativePageLink("product-reviews", "Product Reviews"),
        NativePageLink("product-detail", "Product Detail"),
        NativePageLink("all-products", "All Products"),
    )
}

/* ─── ViewModel ──────────────────────────────────────────────────────────── */

enum class QaFilter { ALL, ANSWERED, UNANSWERED }

@Serializable internal data class QaArchive(
    val success: Boolean = false, val canAnswer: Boolean = false,
    val count: Int, val data: List<ProductQaItemDto>, val total: Int,
    val hasMore: Boolean, val nextCursor: String? = null,
)
internal interface QaArchiveApi {
    @POST("api/products/{id}/qa")
    suspend fun answer(@Path("id") id: String,@Body body: QaAnswerBody):Response<QaAnswerReceipt>
    @POST("api/products/{id}/qa/filings")
    suspend fun file(@Path("id") id: String, @Header("Idempotency-Key") key: String, @Body body: QaFilingBody): Response<QaFilingReceipt>
    @GET("api/products/{id}/qa")
    suspend fun archive(@Path("id") id: String, @Query("view") view: String = "archive",
                        @Query("limit") limit: Int = 20, @Query("cursor") cursor: String? = null): Response<QaArchive>
}
@Serializable internal data class QaAnswerBody(val qaId:String,val answer:String)
@Serializable internal data class QaAnswerData(val id:String,val answeredAt:String)
@Serializable internal data class QaAnswerReceipt(val success:Boolean,val data:QaAnswerData)
internal fun exactQaAnswer(id:String,code:Int,receipt:QaAnswerReceipt?):QaAnswerData? =
    receipt?.takeIf{code==200&&it.success}?.data?.takeIf{it.id==id&&it.answeredAt.isNotBlank()}
enum class QaAnswerStatus { EDIT, SENDING, RECORDED, UNCERTAIN, NOT_ALLOWED, REJECTED }
data class QaAnswerUi(val id:String="",val draft:String="",val status:QaAnswerStatus=QaAnswerStatus.EDIT,val refreshed:Boolean=false)

@Serializable internal data class QaFilingBody(val question: String, val recoverOnly: Boolean = false)
@Serializable data class QaFilingData(val id: String, val productId: String, val question: String, val askedAt: String)
@Serializable internal data class QaFilingReceipt(val success: Boolean, val replayed: Boolean, val data: QaFilingData)
internal fun exactQaReceipt(productId: String, draft: String, code: Int, receipt: QaFilingReceipt?): QaFilingData? =
    receipt?.takeIf { it.success && ((code == 201 && !it.replayed) || (code == 200 && it.replayed)) }
        ?.data?.takeIf { it.id.isNotBlank() && it.productId == productId && it.question == draft && it.askedAt.isNotBlank() }
internal fun validQaDraft(draft: String): Boolean = draft.trim().length in 5..500
enum class QaWriteState { EDIT, SENDING, UNKNOWN, NOT_FILED, RECORDED, CONFLICT, SIGN_IN, REJECTED }
private data class PendingQaFiling(val owner: String, val origin: String, val productId: String, val key: String, val question: String)

internal fun validQaArchive(body: QaArchive): Boolean =
    body.success && body.count == body.data.size && body.total >= body.count &&
        (!body.hasMore || !body.nextCursor.isNullOrBlank()) &&
        body.data.all { it.id.isNotBlank() && it.question.isNotBlank() } &&
        body.data.distinctBy { it.id }.size == body.data.size

data class ProductQaUiState(
    val productId: String = "",
    val product: ProductDetailDto? = null,
    val loading: Boolean = false,
    val error: Boolean = false,
    val qas: List<ProductQaItemDto> = emptyList(),
    val filter: QaFilter = QaFilter.ALL,
    val searchText: String = "",
    val pickerQuery: String = "",
    val pickerResults: List<ProductDto> = emptyList(),
    val pickerSearching: Boolean = false,
    val pickerTouched: Boolean = false,
    val pickerError: Boolean = false,
    val canAnswer: Boolean = false,
    val signedIn: Boolean = false,
    val nextCursor: String? = null,
    val total: Int = 0,
    val paging: Boolean = false,
    val pageError: Boolean = false,
    val questionDraft: String = "",
    val writeState: QaWriteState = QaWriteState.EDIT,
    val recorded: QaFilingData? = null,
    val answer: QaAnswerUi = QaAnswerUi(),
)

internal fun qaPublicProduct(product: ProductDetailDto?, id: String): Boolean =
    product != null && product.id == id && product.isActive && product.isApproved

class ProductQaViewModel(private val appContext: Context) : ViewModel() {
    private val _state = MutableStateFlow(ProductQaUiState())
    val state: StateFlow<ProductQaUiState> = _state.asStateFlow()
    private var loadJob: Job? = null
    private var pickerJob: Job? = null
    private var generation = 0
    private var pickerGeneration = 0
    private var loadedOwner: String? = null
    private var loadedOrigin: String? = null
    private var pageJob: Job? = null
    private var pending: PendingQaFiling? = null
    private var writeJob: Job? = null
    private var answerJob: Job? = null

    private suspend fun client(token: String?, boundBase: String? = null): retrofit2.Retrofit {
        val base = boundBase ?: ServerConfig.resolve(appContext).trimEnd('/')
        val builder = OkHttpClient.Builder().retryOnConnectionFailure(false)
        if (token != null) builder.addInterceptor { chain ->
            chain.proceed(chain.request().newBuilder().header("Authorization", "Bearer " + token).build())
        }
        return Retrofit.Builder().baseUrl(base + "/").client(builder.build()).addConverterFactory(ApiClient.json.asConverterFactory("application/json".toMediaType())).build()
    }
    fun load(query: String) {
        val id = RouteQueryHelper.queryParam(query, "productId").ifBlank { RouteQueryHelper.queryParam(query, "id") }
        if (id.isNotBlank()) pick(id) else if (_state.value.productId.isNotBlank()) pick(_state.value.productId)
    }
    fun setFilter(filter: QaFilter) { _state.update { it.copy(filter = filter) } }
    fun setSearchText(text: String) { _state.update { it.copy(searchText = text) } }
    fun onPickerQueryChange(value: String) {
        pickerJob?.cancel(); ++pickerGeneration
        _state.update { it.copy(pickerQuery = value, pickerTouched = false, pickerSearching = false, pickerError = false, pickerResults = emptyList()) }
    }
    fun pickerSearch() {
        val q = _state.value.pickerQuery.trim()
        if (q.isEmpty()) return
        pickerJob?.cancel(); val request = ++pickerGeneration
        _state.update { it.copy(pickerSearching = true, pickerTouched = true, pickerError = false) }
        pickerJob = viewModelScope.launch {
            try {
                val result = client(null).create(ZylodApi::class.java).products(search = q, page = 1)
                if (request != pickerGeneration) return@launch
                val data = result.takeIf { it.success }?.data ?: error("catalog response")
                _state.update { it.copy(pickerSearching = false, pickerResults = data.filter { row -> row.id.isNotBlank() }.distinctBy { row -> row.id }) }
            } catch (e: CancellationException) { throw e } catch (_: Exception) {
                if (request == pickerGeneration) _state.update { it.copy(pickerSearching = false, pickerError = true) }
            }
        }
    }
    fun pick(id: String) {
        if (id.isBlank()) return
        if ((_state.value.writeState == QaWriteState.SENDING || _state.value.answer.status == QaAnswerStatus.SENDING) && _state.value.productId == id) return
        loadJob?.cancel(); pageJob?.cancel(); val request = ++generation
        val owner = SessionManager.token()
        val old = _state.value
        val keep = id == old.productId && loadedOwner == owner
        if (!keep) {
            // Do not transfer any draft to another owner/product; an outstanding filing is not automatically retried.
            pending = null
            writeJob?.cancel(); answerJob?.cancel()
        }
        loadedOwner = owner
        _state.update {
            it.copy(productId = id, product = null, loading = true, error = false,
                qas = emptyList(), canAnswer = false, signedIn = false, nextCursor = null, total = 0, paging = false, pageError = false,
                filter = if (it.productId == id) it.filter else QaFilter.ALL,
                searchText = if (it.productId == id) it.searchText else "",
                questionDraft = if (keep) it.questionDraft else "",
                writeState = if (keep) it.writeState else QaWriteState.EDIT,
                recorded = if (keep) it.recorded else null, answer=if(keep)it.answer.copy(refreshed=it.answer.status==QaAnswerStatus.UNCERTAIN) else QaAnswerUi())
        }
        loadJob = viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(appContext).trimEnd('/')
                val guest = client(null,base).create(ProductDetailApi::class.java)
                val pd = guest.product(id)
                val product = pd.body()?.takeIf { pd.isSuccessful && it.success }?.data
                if (!qaPublicProduct(product, id)) error("product unavailable")
                val api = client(owner,base).create(QaArchiveApi::class.java)
                val response = api.archive(id)
                val body = response.body()?.takeIf { response.isSuccessful && validQaArchive(it) }
                    ?: error("questions unavailable")
                if (request != generation) return@launch
                if (ServerConfig.resolve(appContext).trimEnd('/') != base) error("origin changed")
                loadedOrigin = base
                val sameOwner = owner != null && owner == SessionManager.token()
                _state.update { it.copy(product = product, loading = false, qas = body.data
                    .filter { row -> row.id.isNotBlank() && row.question.isNotBlank() }.distinctBy { row -> row.id },
                    canAnswer = body.canAnswer && sameOwner, signedIn = sameOwner, total = body.total, nextCursor = body.nextCursor.takeIf { body.hasMore }) }
            } catch (e: CancellationException) { throw e } catch (_: Exception) {
                if (request == generation) _state.update { it.copy(loading = false, error = true, product = null, qas = emptyList()) }
            }
        }
    }
    fun loadNext() {
        val current = _state.value
        val cursor = current.nextCursor ?: return
        if (current.loading || current.paging || current.error) return
        if (loadedOwner != SessionManager.token()) { pick(current.productId); return }
        val captured = loadedOwner
        val request = generation
        _state.update { it.copy(paging = true, pageError = false) }
        pageJob = viewModelScope.launch {
            try {
                val base = loadedOrigin ?: error("origin unavailable")
                if (ServerConfig.resolve(appContext).trimEnd('/') != base) { pick(current.productId); return@launch }
                val response = client(captured,base).create(QaArchiveApi::class.java).archive(current.productId, cursor = cursor)
                val body = response.body()?.takeIf { response.isSuccessful && validQaArchive(it) && (it.nextCursor != cursor || !it.hasMore) }
                    ?: error("page unavailable")
                if (request != generation) return@launch
                if (captured != SessionManager.token()) { pick(current.productId); return@launch }
                _state.update { it.copy(qas = (it.qas + body.data).distinctBy { row -> row.id }, paging = false,
                    total = body.total, nextCursor = body.nextCursor.takeIf { body.hasMore },
                    canAnswer = body.canAnswer && captured != null) }
            } catch (e: CancellationException) { throw e } catch (_: Exception) {
                if (request == generation) _state.update { it.copy(paging = false, pageError = true) }
            }
        }
    }

    fun prepareAnswer(id:String){
        val s=_state.value
        if(!s.canAnswer||s.qas.singleOrNull{it.id==id}?.answer?.isNotBlank()==true||s.qas.none{it.id==id})return
        if(s.answer.status==QaAnswerStatus.SENDING||s.answer.status==QaAnswerStatus.UNCERTAIN&&s.answer.id!=id)return
        if(s.answer.id!=id||s.answer.status==QaAnswerStatus.RECORDED)_state.update{it.copy(answer=QaAnswerUi(id))}
    }
    fun editAnswer(value:String){
        _state.update{if(it.answer.status in setOf(QaAnswerStatus.EDIT,QaAnswerStatus.REJECTED))it.copy(answer=it.answer.copy(draft=value,status=QaAnswerStatus.EDIT))else it}
    }
    fun clearAnswer(){
        if(_state.value.answer.status !in setOf(QaAnswerStatus.SENDING,QaAnswerStatus.UNCERTAIN))_state.update{it.copy(answer=QaAnswerUi())}
    }
    fun acknowledgeRefreshedAnswer(){
        val a=_state.value.answer
        val row=_state.value.qas.singleOrNull{it.id==a.id}?:return
        if(a.status==QaAnswerStatus.UNCERTAIN&&a.refreshed&&!_state.value.loading){
            // A fresh row can establish its current answer, not who filed it.
            _state.update{it.copy(answer=if(row.answer.isNullOrBlank())a.copy(status=QaAnswerStatus.EDIT)else QaAnswerUi())}
        }
    }
    fun sendAnswer(){
        val s=_state.value;val a=s.answer
        val owner=SessionManager.token();val base=loadedOrigin
        val row=s.qas.singleOrNull{it.id==a.id}
        if(!s.canAnswer||owner==null||owner!=loadedOwner||base==null||s.loading||row==null||!row.answer.isNullOrBlank()||
            a.status !in setOf(QaAnswerStatus.EDIT,QaAnswerStatus.REJECTED)||a.draft.trim().length !in 2..2000)return
        val attempt=generation;val answer=a.draft.trim()
        _state.update{it.copy(answer=a.copy(status=QaAnswerStatus.SENDING))}
        answerJob=viewModelScope.launch{
            try{
                if(ServerConfig.resolve(appContext).trimEnd('/')!=base||SessionManager.token()!=owner)error("scope changed")
                val response=client(owner,base).create(QaArchiveApi::class.java).answer(s.productId,QaAnswerBody(a.id,answer))
                if(attempt!=generation||SessionManager.token()!=owner)return@launch
                val receipt=exactQaAnswer(a.id,response.code(),response.body())
                if(receipt!=null){
                    _state.update{it.copy(qas=it.qas.map{q->if(q.id==a.id)q.copy(answer=answer,answeredAt=receipt.answeredAt)else q},answer=a.copy(draft=answer,status=QaAnswerStatus.RECORDED))}
                    return@launch
                }
                _state.update{it.copy(answer=a.copy(status=when(response.code()){
                    401,403->QaAnswerStatus.NOT_ALLOWED
                    400,422,429->QaAnswerStatus.REJECTED
                    else->QaAnswerStatus.UNCERTAIN
                }))}
            }catch(e:CancellationException){throw e}catch(_:Exception){if(attempt==generation)_state.update{it.copy(answer=a.copy(status=QaAnswerStatus.UNCERTAIN))}}
        }
    }

    fun editQuestion(value: String) {
        if (pending != null || _state.value.writeState == QaWriteState.SENDING) return
        _state.update { it.copy(questionDraft = value, writeState = QaWriteState.EDIT, recorded = null) }
    }
    fun newQuestion() {
        if (pending != null || _state.value.writeState == QaWriteState.SENDING) return
        _state.update { it.copy(questionDraft = "", writeState = QaWriteState.EDIT, recorded = null) }
    }
    fun fileQuestion(recoverOnly: Boolean = false) {
        val current = _state.value
        if (current.writeState == QaWriteState.SENDING || current.product == null || current.loading) return
        val token = SessionManager.token()
        if (token == null || token != loadedOwner) {
            _state.update { it.copy(writeState = QaWriteState.SIGN_IN) }; return
        }
        if (recoverOnly && pending == null) return
        if (!recoverOnly && pending != null && current.writeState != QaWriteState.NOT_FILED) return
        if (!validQaDraft(current.questionDraft)) return
        val generationAtWrite = generation
        _state.update { it.copy(writeState = QaWriteState.SENDING) }
        writeJob = viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(appContext).trimEnd('/')
                if (token != SessionManager.token() || current.productId != _state.value.productId || loadedOrigin != base) {
                    _state.update { it.copy(writeState = QaWriteState.SIGN_IN) }; return@launch
                }
                val filing = pending ?: PendingQaFiling(token,base,current.productId,UUID.randomUUID().toString(),current.questionDraft.trim()).also{pending=it}
                if (filing.owner != token || filing.origin != base || filing.productId != current.productId) {
                    _state.update { it.copy(writeState = QaWriteState.CONFLICT) }; return@launch
                }
                val response = client(token,base).create(QaArchiveApi::class.java).file(filing.productId,filing.key,QaFilingBody(filing.question,recoverOnly))
                if (generationAtWrite != generation || token != SessionManager.token()) return@launch
                if (ServerConfig.resolve(appContext).trimEnd('/') != base) { _state.update { it.copy(writeState = QaWriteState.UNKNOWN) }; return@launch }
                val record = exactQaReceipt(filing.productId,filing.question,response.code(),response.body())
                if (record != null) {
                    pending = null
                    _state.update { it.copy(recorded = record, writeState = QaWriteState.RECORDED) }
                    return@launch
                }
                val code = runCatching {
                    ApiClient.json.decodeFromString<JsonObject>(response.errorBody()?.string().orEmpty())["code"]?.jsonPrimitive?.contentOrNull
                }.getOrNull()
                val result = when {
                    response.code() == 409 && code == "filing_not_found" && recoverOnly -> QaWriteState.NOT_FILED
                    response.code() == 409 && code in setOf("filing_changed","filing_unavailable") -> QaWriteState.CONFLICT
                    response.code() == 401 || response.code() == 403 -> QaWriteState.SIGN_IN
                    response.code() in setOf(400,404,422,429) && !recoverOnly && current.writeState in setOf(QaWriteState.EDIT,QaWriteState.REJECTED) -> {
                        pending = null; QaWriteState.REJECTED
                    }
                    else -> QaWriteState.UNKNOWN
                }
                _state.update { it.copy(writeState = result) }
            } catch (e: CancellationException) { throw e } catch (_: Exception) {
                if (generationAtWrite == generation) _state.update { it.copy(writeState = QaWriteState.UNKNOWN) }
            }
        }
    }

}

/* ─── Screen ─────────────────────────────────────────────────────────────── */

/**
 * Typed Product Q&A (t282). Sub-page: back arrow present; picker when the
 * query carries no productId.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProductQaScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    val context = LocalContext.current
    val vm: ProductQaViewModel = viewModel(key = "native-product-qa") {
        ProductQaViewModel(context.applicationContext)
    }
    val state by vm.state.collectAsStateWithLifecycle()

    // Re-resolve on EVERY entry (ReviewsListScreen parity — a question asked
    // on the PDP shows up on the way back).
    LaunchedEffect(query) { vm.load(query) }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        zText("পণ্যের প্রশ্নোত্তর", "Product Q&A"),
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Black,
                        color = MaterialTheme.colorScheme.primary,
                    )
                },
                navigationIcon = {
                    if (onBack != null) {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Outlined.ArrowBack, zText("ফিরে যান", "Go back"), tint = MaterialTheme.colorScheme.onSurface)
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
            )
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            when {
                state.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
                // No product in the query and none browsed yet → the picker.
                state.productId.isBlank() -> QaPicker(state = state, vm = vm)
                state.error -> QaError(
                    message = zText("প্রশ্নোত্তর লোড করা যায়নি। পণ্যটি অনুপলব্ধ হতে পারে।", "Could not load questions. The product may be unavailable."),
                    onRetry = { vm.pick(state.productId) },
                )
                else -> QaContent(state = state, vm = vm, openPage = openPage)
            }
        }
    }
}

/* ─── picker (no productId) ──────────────────────────────────────────────── */

@Composable
private fun QaPicker(state: ProductQaUiState, vm: ProductQaViewModel) {
    Column(
        Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(72.dp)
                .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(50)),
        ) {
            Icon(
                Icons.Outlined.Forum,
                null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(32.dp),
            )
        }
        Text(
            zText("প্রশ্নোত্তর দেখতে পণ্য বাছুন", "Pick a product to browse its Q&A"),
            fontSize = 16.sp,
            fontWeight = FontWeight.Black,
            modifier = Modifier.padding(top = 14.dp),
        )
        Text(
            zText("আসল পণ্য খুঁজে ক্রেতাদের প্রকাশিত প্রশ্ন দেখুন।", "Search the catalog and read published questions."),
            fontSize = 12.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp),
        )
        OutlinedTextField(
            value = state.pickerQuery,
            onValueChange = vm::onPickerQueryChange,
            singleLine = true,
            placeholder = { Text(zText("পণ্য খুঁজুন…", "Search products…"), fontSize = 13.sp) },
            leadingIcon = { Icon(Icons.Outlined.Search, null, tint = MaterialTheme.colorScheme.primary) },
            trailingIcon = {
                if (state.pickerSearching) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                }
            },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { vm.pickerSearch() }),
            shape = RoundedCornerShape(14.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = MaterialTheme.colorScheme.primary,
                unfocusedBorderColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.5f),
            ),
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 16.dp),
        )
        TextButton(onClick=vm::pickerSearch,enabled=state.pickerQuery.isNotBlank()&&!state.pickerSearching,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("খুঁজুন","Search"))}
        LazyColumn(
            contentPadding = PaddingValues(vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxSize(),
        ) {
            if (state.pickerError) item { Text(zText("পণ্য খোঁজা যায়নি। আবার চেষ্টা করুন।", "Search failed. Try again.")); TextButton(onClick = vm::pickerSearch) { Text(zText("আবার চেষ্টা", "Retry")) } }
            items(state.pickerResults, key = { "pick-${it.id}" }, contentType = { "picker-row" }) { product ->
                PickerRow(product = product, onPick = { vm.pick(product.id) })
            }
            if (!state.pickerError && state.pickerTouched && state.pickerQuery.isNotBlank() && !state.pickerSearching && state.pickerResults.isEmpty()) {
                item(key = "picker-empty", contentType = "empty") {
                    Text(
                        zText("মিলে যাওয়া পণ্য নেই", "No matching products"),
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun PickerRow(product: ProductDto, onPick: () -> Unit) {
    val context = LocalContext.current
    val url = remember(product.firstImage) { resolveUrl(product.firstImage) }
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onPick),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(10.dp)) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(48.dp)
                    .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(10.dp)),
            ) {
                if (url != null) {
                    val placeholderColor = MaterialTheme.colorScheme.surfaceVariant
                    val placeholder = remember(placeholderColor) { ColorPainter(placeholderColor) }
                    AsyncImage(
                        model = remember(url) { ImageRequest.Builder(context).data(url).crossfade(200).build() },
                        contentDescription = product.name,
                        placeholder = placeholder,
                        error = placeholder,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxSize(),
                    )
                } else {
                    Text(
                        product.name.take(1).uppercase(),
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Black,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    product.name,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    zText("প্রশ্নোত্তর দেখুন", "View Q&A"),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Black,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
        }
    }
}

/* ─── Q&A content (productId present) ────────────────────────────────────── */

@Composable
private fun QaContent(
    state: ProductQaUiState,
    vm: ProductQaViewModel,
    openPage: (pageId: String, query: String) -> Unit,
) {
    // t297-fix: hoisted OUT of the LazyColumn builder lambda — LazyListScope
    // is not a @Composable context, so remember() there is a hard compile
    // error ("@Composable invocations are only allowed from a @Composable
    // function"). Same computation, now in the composable body.
    var selectedId by remember(state.productId) { mutableStateOf<String?>(null) }
    var composing by remember(state.productId) { mutableStateOf(false) }
    var review by remember(state.productId) { mutableStateOf(false) }
    var answering by remember(state.productId){mutableStateOf(false)}
    var answerReview by remember(state.productId){mutableStateOf(false)}
    if(answering){
        val a=state.answer
        val row=state.qas.singleOrNull{it.id==a.id}
        AlertDialog(onDismissRequest={if(a.status!=QaAnswerStatus.SENDING){answering=false;answerReview=false}},title={Text(if(answerReview)zText("উত্তর নিশ্চিত করুন","Review answer")else zText("প্রশ্নের উত্তর দিন","Answer question"))},
            text={Column(Modifier.verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
                row?.let{Text(it.question,fontWeight=FontWeight.Bold)}
                Text(zText("উত্তর প্রকাশ্যে দেখা যায়। ব্যক্তিগত তথ্য লিখবেন না।","Answers are public. Do not include private information."))
                if(!answerReview&&a.status in setOf(QaAnswerStatus.EDIT,QaAnswerStatus.REJECTED))OutlinedTextField(a.draft,vm::editAnswer,modifier=Modifier.fillMaxWidth(),label={Text(zText("উত্তর","Answer"))},minLines=3,maxLines=6)
                else Text(a.draft)
                when(a.status){
                    QaAnswerStatus.SENDING->CircularProgressIndicator()
                    QaAnswerStatus.RECORDED->Text(zText("উত্তর নথিভুক্ত হয়েছে।","Answer recorded."))
                    QaAnswerStatus.UNCERTAIN->Text(zText("উত্তরের ফল নিশ্চিত নয়। প্রশ্নের বর্তমান তথ্য দেখুন; নতুন করে পাঠাবেন না।","Answer result is uncertain. Refresh the current question; do not resend automatically."))
                    QaAnswerStatus.NOT_ALLOWED->Text(zText("উত্তর দেওয়ার অনুমতি নেই।","Not allowed to answer."))
                    QaAnswerStatus.REJECTED->Text(zText("উত্তর গ্রহণ করা হয়নি।","Answer was not accepted."))
                    else->Unit
                }
                if(a.status==QaAnswerStatus.UNCERTAIN&&a.refreshed&&row!=null)Text(row.answer?.takeIf(String::isNotBlank)?:zText("বর্তমান রেকর্ডে উত্তর নেই।","Current record has no answer."))
            }},confirmButton={
                when(a.status){
                    QaAnswerStatus.EDIT,QaAnswerStatus.REJECTED->TextButton({if(answerReview)vm.sendAnswer()else answerReview=true},enabled=a.draft.trim().length in 2..2000){Text(if(answerReview)zText("উত্তর পাঠান","Send answer")else zText("পরবর্তী ধাপ","Review"))}
                    QaAnswerStatus.UNCERTAIN->TextButton({if(a.refreshed&&row!=null){vm.acknowledgeRefreshedAnswer();answerReview=false;answering=false}else{vm.pick(state.productId);answering=false;answerReview=false}}){Text(if(a.refreshed&&row!=null)zText("বর্তমান রেকর্ড দেখেছি","Acknowledge current record")else zText("প্রশ্ন আবার লোড করুন","Refresh questions"))}
                    QaAnswerStatus.RECORDED->TextButton({vm.clearAnswer();answering=false;answerReview=false}){Text(zText("ফিরে যান","Back"))}
                    else->Unit
                }
            },dismissButton={TextButton({answering=false;answerReview=false},enabled=a.status!=QaAnswerStatus.SENDING){Text(zText("বন্ধ করুন","Close"))}})
    }
    if (composing) {
        AlertDialog(onDismissRequest = { if (state.writeState != QaWriteState.SENDING) { composing = false; review = false } },
            title = { Text(if(review)zText("প্রশ্ন নিশ্চিত করুন","Review question") else zText("প্রশ্ন লিখুন","Write a question")) },
            text = { Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement=Arrangement.spacedBy(12.dp)) {
                Text(state.product?.name.orEmpty(),fontWeight=FontWeight.Bold)
                Text(zText("প্রশ্নটি প্রকাশ্যে দেখা যেতে পারে। ব্যক্তিগত ফোন, ইমেইল বা ঠিকানা লিখবেন না। উত্তরের নিশ্চয়তা নেই।","Your question may be public. Do not include private phone, email or address. An answer is not guaranteed."))
                if (review || state.writeState !in setOf(QaWriteState.EDIT,QaWriteState.REJECTED)) Text(state.questionDraft)
                else OutlinedTextField(state.questionDraft,vm::editQuestion, modifier=Modifier.fillMaxWidth(),label={Text(zText("প্রশ্ন","Question"))},minLines=3,maxLines=7,
                    supportingText={Text(zText("৫–৫০০ অক্ষর","5–500 characters"))},isError=state.questionDraft.isNotEmpty()&&!validQaDraft(state.questionDraft))
                when(state.writeState) {
                    QaWriteState.SENDING -> CircularProgressIndicator()
                    QaWriteState.UNKNOWN -> Text(zText("রেকর্ড নিশ্চিত হয়নি। নতুন প্রশ্ন না পাঠিয়ে আগের অনুরোধটি যাচাই করুন।","Filing is uncertain. Check the earlier request before sending another."))
                    QaWriteState.NOT_FILED -> Text(zText("এই অনুরোধের রেকর্ড পাওয়া যায়নি। একই অনুরোধ আবার পাঠাতে পারেন।","No filing found for this request. You may send the same request again."))
                    QaWriteState.RECORDED -> Text(zText("প্রশ্ন নথিভুক্ত হয়েছে। উত্তর বা বর্তমান প্রকাশনার নিশ্চয়তা নয়।","Question recorded. An answer or current visibility is not guaranteed."),fontWeight=FontWeight.Bold)
                    QaWriteState.CONFLICT -> Text(zText("আগের রেকর্ড যাচাই করা যায়নি। পুনরায় প্রশ্ন পাঠাবেন না।","Previous record could not be verified. Do not automatically resend."))
                    QaWriteState.SIGN_IN -> Text(zText("সেশন বদলেছে বা শেষ হয়েছে। নতুন প্রশ্ন পাঠানো হয়নি।","Session changed or expired. No new filing was confirmed."))
                    QaWriteState.REJECTED -> Text(zText("প্রশ্ন গৃহীত হয়নি। লিখিত তথ্য ও সংযোগ পরীক্ষা করুন।","Question was not accepted. Check the draft and connection."))
                    else -> Unit
                }
            } },
            confirmButton = {
                when(state.writeState){
                    QaWriteState.EDIT,QaWriteState.REJECTED -> TextButton(onClick={if(review)vm.fileQuestion() else review=true},enabled=validQaDraft(state.questionDraft)) { Text(if(review)zText("প্রশ্ন পাঠান","Send question") else zText("পরবর্তী ধাপ","Review")) }
                    QaWriteState.UNKNOWN -> TextButton(onClick={vm.fileQuestion(true)}){Text(zText("রেকর্ড যাচাই","Check receipt"))}
                    QaWriteState.NOT_FILED -> TextButton(onClick={vm.fileQuestion()}){Text(zText("একই অনুরোধ আবার পাঠান","Retry same request"))}
                    QaWriteState.RECORDED -> TextButton(onClick={vm.newQuestion();composing=false;review=false;vm.pick(state.productId)}){Text(zText("ফিরে যান","Back"))}
                    else -> Unit
                }
            },
            dismissButton={TextButton(onClick={composing=false;review=false},enabled=state.writeState!=QaWriteState.SENDING){Text(zText("বন্ধ করুন","Close"))}})
    }
    val selected = state.qas.firstOrNull { it.id == selectedId }
    if (selected != null) AlertDialog(onDismissRequest = { selectedId = null }, title = { Text(zText("প্রশ্নের বিস্তারিত", "Question details")) }, text = { Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) { Text(selected.question); Text(selected.answer?.takeIf { it.isNotBlank() } ?: zText("এখনও উত্তর নেই", "Not answered yet")) } }, confirmButton = { TextButton(onClick = { selectedId = null }) { Text(zText("ফিরে যান", "Back")) } })
    val visible = remember(state.qas, state.filter, state.searchText) {
        val text = state.searchText.trim()
        state.qas.filter { qa ->
            val matchesFilter = when (state.filter) {
                QaFilter.ALL -> true
                QaFilter.ANSWERED -> !qa.answer.isNullOrBlank()
                QaFilter.UNANSWERED -> qa.answer.isNullOrBlank()
            }
            val matchesText = text.isEmpty() ||
                qa.question.contains(text, ignoreCase = true) ||
                qa.answer.orEmpty().contains(text, ignoreCase = true)
            matchesFilter && matchesText
        }
    }

    LazyColumn(
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        // Header card — the product context (tap → PDP, web parity).
        item(key = "qa-header", contentType = "header") {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.surfaceContainer,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { openPage("product-detail", "productId=${state.productId}") },
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(10.dp)) {
                    val context = LocalContext.current
                    val url = remember(state.product?.thumbnailUrl) { resolveUrl(state.product?.thumbnailUrl) }
                    Box(
                        contentAlignment = Alignment.Center,
                        modifier = Modifier
                            .size(52.dp)
                            .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(10.dp)),
                    ) {
                        if (url != null) {
                            val placeholderColor = MaterialTheme.colorScheme.surfaceVariant
                            val placeholder = remember(placeholderColor) { ColorPainter(placeholderColor) }
                            AsyncImage(
                                model = remember(url) { ImageRequest.Builder(context).data(url).crossfade(200).build() },
                                contentDescription = state.product?.name,
                                placeholder = placeholder,
                                error = placeholder,
                                contentScale = ContentScale.Fit,
                                modifier = Modifier.fillMaxSize(),
                            )
                        } else {
                            Icon(
                                Icons.Outlined.Forum,
                                null,
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(20.dp),
                            )
                        }
                    }
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            state.product?.name ?: zText("পণ্য", "Product"),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 2.dp)) {
                            Text(
                                zText("পণ্যের বিস্তারিত", "Product details"),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Black,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            Spacer(Modifier.weight(1f))
                            Text(
                                zText("${LocalZylodLanguage.current.digits(state.qas.size.toString())}টি প্রশ্ন দেখানো হচ্ছে", "${state.qas.size} questions shown"),
                                fontSize = 10.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }

        // Filter chips — All / Answered / Unanswered (web parity).
        item(key = "qa-filters", contentType = "filters") {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                QaFilter.entries.forEach { filter ->
                    FilterChip(
                        selected = state.filter == filter,
                        onClick = { vm.setFilter(filter) },
                        label = { Text(when(filter) { QaFilter.ALL -> zText("সব", "All"); QaFilter.ANSWERED -> zText("উত্তর আছে", "Answered"); QaFilter.UNANSWERED -> zText("অপেক্ষায়", "Unanswered") }, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.12f),
                            selectedLabelColor = MaterialTheme.colorScheme.primary,
                        ),
                    )
                }
            }
        }

        // Text filter — the web's search box over questions/answers.
        item(key = "qa-search", contentType = "search") {
            OutlinedTextField(
                value = state.searchText,
                onValueChange = vm::setSearchText,
                singleLine = true,
                placeholder = { Text(zText("প্রশ্ন খুঁজুন…", "Filter questions…"), fontSize = 13.sp) },
                leadingIcon = { Icon(Icons.Outlined.Search, null, tint = MaterialTheme.colorScheme.onSurfaceVariant) },
                shape = RoundedCornerShape(12.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = MaterialTheme.colorScheme.primary,
                    unfocusedBorderColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.5f),
                ),
                modifier = Modifier.fillMaxWidth(),
            )
        }

        if (visible.isEmpty()) {
            item(key = "qa-empty", contentType = "empty") {
                Text(
                    if (state.qas.isEmpty()) {
                        zText("এখনও প্রকাশিত প্রশ্ন নেই।", "No published questions yet.")
                    } else if (state.searchText.isBlank()) {
                        zText("এই ফিল্টারে প্রশ্ন নেই।", "No questions in this filter.")
                    } else {
                        zText("মিলে যাওয়া প্রশ্ন নেই", "No matching questions")
                    },
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 32.dp),
                )
            }
        } else {
            items(visible, key = { "qa-${it.stableKey}" }, contentType = { "qa-row" }) { qa ->
                QaRow(qa = qa, openPage = openPage, productId = state.productId, canAnswer = state.canAnswer, onDetails = { selectedId = qa.id }, onAnswer={vm.prepareAnswer(qa.id);if(state.answer.id==qa.id||state.answer.status!=QaAnswerStatus.UNCERTAIN){answering=true;answerReview=false}})
            }
        }

        if(state.answer.status==QaAnswerStatus.UNCERTAIN)item(key="qa-answer-recovery"){
            OutlinedButton(onClick={answering=true;answerReview=false},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(zText("আগের উত্তরের রেকর্ড যাচাই","Check previous answer"))}
        }
        if (state.nextCursor != null) item(key = "qa-next") {
            if (state.pageError) Text(zText("পরের প্রশ্নগুলো লোড হয়নি।","Could not load the next questions."))
            OutlinedButton(onClick = vm::loadNext, enabled = !state.paging, modifier = Modifier.fillMaxWidth().heightIn(min=48.dp)) {
                Text(if (state.paging) zText("লোড হচ্ছে…","Loading…") else zText("আরও প্রশ্ন দেখুন","Show more questions"))
            }
            Text(zText("ফিল্টার কেবল এখন পর্যন্ত লোড করা প্রশ্নে প্রযোজ্য।","Filters apply to the questions loaded so far."))
        }
        // The web routes asking to the PDP rail — this button is that hop.
        item(key = "qa-ask", contentType = "footer") {
            Button(
                onClick = { if (state.signedIn && SessionManager.token()!=null) composing = true else openPage("product-detail", "productId=${state.productId}") },
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp)
                    .height(48.dp),
            ) {
                Text(if(state.signedIn)zText("প্রশ্ন করুন","Ask a question") else zText("প্রশ্ন করতে পণ্যের পৃষ্ঠা থেকে লগইন করুন","Sign in from product page to ask"), fontSize = 13.sp, fontWeight = FontWeight.Bold)
            }
        }
        item(key = "spacer", contentType = "spacer") { Spacer(Modifier.height(4.dp)) }
    }
}

/** stableKey for the shared ProductQaItemDto (id, hash fallback). */
private val ProductQaItemDto.stableKey: String
    get() = id.takeIf(String::isNotBlank) ?: "qa-${hashCode()}"

@Composable
private fun QaRow(
    qa: ProductQaItemDto,
    openPage: (pageId: String, query: String) -> Unit,
    productId: String,
    canAnswer: Boolean,
    onDetails: () -> Unit,
    onAnswer: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline.copy(alpha = 0.5f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Icon(
                    Icons.Outlined.Forum,
                    null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp),
                )
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        qa.question,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    Text(
                        zText("প্রশ্নকর্তা", "Question author") + (qa.askedAt?.let { " · " + formatQaDate(it) } ?: ""),
                        fontSize = 10.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
            }
            val answer = qa.answer
            if (answer.isNullOrBlank()) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 8.dp)) {
                    Text(
                        zText("এখনও উত্তর নেই", "Not answered yet"),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.weight(1f))
                    if (canAnswer) TextButton(onClick=onAnswer,modifier=Modifier.heightIn(min=48.dp)){Text(zText("উত্তর দিন","Answer"))}
                }
            } else {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp),
                ) {
                    Column(Modifier.padding(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                Icons.Outlined.CheckCircle,
                                null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(14.dp),
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                zText("প্রকাশিত উত্তর", "Published answer"),
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            val answeredAt = qa.answeredAt
                            if (!answeredAt.isNullOrBlank()) {
                                Spacer(Modifier.weight(1f))
                                Text(
                                    formatQaDate(answeredAt),
                                    fontSize = 9.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                        Text(
                            answer,
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                }
            }
            TextButton(onClick = onDetails, modifier = Modifier.height(48.dp)) { Text(zText("প্রশ্নের বিস্তারিত", "Question details")) }
            if (qa.helpful > 0) {
                Text(
                    zText("${LocalZylodLanguage.current.digits(qa.helpful.toString())} জন সহায়ক বলেছেন", "${qa.helpful} found this helpful"),
                    fontSize = 10.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
        }
    }
}

@Composable
private fun QaError(message: String, onRetry: () -> Unit) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 32.dp),
    ) {
        Icon(
            Icons.Outlined.CloudOff,
            null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.size(36.dp),
        )
        Text(
            message,
            fontSize = 13.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 12.dp),
        )
        Button(
            onClick = onRetry,
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier
                .padding(top = 24.dp)
                .height(48.dp),
        ) {
            Text(zText("আবার চেষ্টা", "Retry"), fontSize = 13.sp, fontWeight = FontWeight.Bold)
        }
    }
}

/** "02 Oct 2026" — the web page's fmt() convention (t282 shared util). */
private fun formatQaDate(iso: String): String =
    com.zylod.wholesale.util.formatIsoDate(iso)

private fun resolveUrl(raw: String?): String? {
    if (raw.isNullOrBlank()) return null
    if (raw.startsWith("http")) return raw
    val base = com.zylod.wholesale.data.api.ServerConfig.cached(com.zylod.wholesale.ZylodApp.instance) ?: return null
    return base.trimEnd('/') + raw
}
