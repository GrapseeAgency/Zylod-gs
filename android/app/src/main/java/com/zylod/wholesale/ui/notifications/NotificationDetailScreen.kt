package com.zylod.wholesale.ui.notifications

import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import com.zylod.wholesale.ui.icons.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ui.nav.RouteOwnership.queryParam
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.DELETE
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.data.api.UserProfileSeed
import kotlinx.coroutines.Job
import retrofit2.http.GET
import retrofit2.http.Path

/**
 * t306 — Notification Detail (notification-detail-page.tsx port, real wire):
 * GET api/notifications/[id] auto-marks the row read on open (the route's
 * own contract) and DELETE api/notifications/[id] removes it then pops back —
 * exactly the web page's two actions. The detail row carries the real
 * relatedId, so "View order/product/ticket" opens the REAL target through
 * RouteOwnership (the same targetFor contract the feed's taps use).
 */
@Serializable
data class NoticeRelatedRecord(val id: String? = null, val subOrders: List<NoticeRelatedId> = emptyList(),
    val buyerId: String? = null, val quotes: List<NoticeRelatedId> = emptyList())
@Serializable
data class NoticeRelatedId(val id: String? = null)
@Serializable
data class NoticeRelatedEnvelope(val success: Boolean = false, val data: NoticeRelatedRecord? = null)

@Serializable
data class NotificationDetailEnvelope(
    val success: Boolean = false,
    val data: NativeNotificationDto? = null,
    val error: String? = null,
)

/** GET/DELETE api/notifications/{id} — the detail rail (t306). */
interface NotificationDetailApi {
    @GET("api/notifications/{id}")
    suspend fun detail(@Path("id") id: String): Response<NotificationDetailEnvelope>

    @GET("api/inspections") suspend fun buyerInspection(@retrofit2.http.Query("orderId") order:String,@retrofit2.http.Query("inspectionId") id:String,@retrofit2.http.Query("limit") limit:Int=1):Response<com.zylod.wholesale.data.api.BuyerInspectionEnvelope>
    @GET("api/samples") suspend fun buyerSample(@retrofit2.http.Query("sampleId") id:String,@retrofit2.http.Query("limit") limit:Int=1):Response<com.zylod.wholesale.data.api.BuyerSamplesEnvelope>
    @GET("api/rfq/{id}") suspend fun buyerRfq(@Path("id") id: String): Response<NoticeRelatedEnvelope>
    @GET("api/support/tickets/{id}") suspend fun buyerTicket(@Path("id") id: String): Response<NoticeRelatedEnvelope>
    @GET("api/supplier/support/{id}") suspend fun supplierTicket(@Path("id") id: String): Response<NoticeRelatedEnvelope>
    @GET("api/orders/{id}") suspend fun buyerOrder(@Path("id") id: String): Response<NoticeRelatedEnvelope>
    @GET("api/supplier/orders/{id}") suspend fun supplierOrder(@Path("id") id: String): Response<NoticeRelatedEnvelope>
    @DELETE("api/notifications/{id}")
    suspend fun delete(@Path("id") id: String): Response<MarkReadResponse>
}

enum class NotificationDetailPhase { LOADING, NEEDS_AUTH, NOT_FOUND, ERROR, READY }

data class NotificationDetailUiState(
    val phase: NotificationDetailPhase = NotificationDetailPhase.LOADING,
    val errorMsg: String? = null,
    val notification: NativeNotificationDto? = null,
    val deleting: Boolean = false,
    val deleteError: String? = null,
    val destination: Pair<String,String>? = null,
)

class NotificationDetailViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(NotificationDetailUiState())
    val state: StateFlow<NotificationDetailUiState> = _state.asStateFlow()

    private var readJob: Job? = null

    private suspend fun verifiedDestination(n: NativeNotificationDto, api: NotificationDetailApi): Pair<String,String>? {
        val role = SessionManager.userJson()?.let { raw ->
            runCatching { ApiClient.json.decodeFromString(UserProfileSeed.serializer(), raw).userType }.getOrNull()
        }
        if (role != "buyer" && role != "supplier") return null
        val typed=n.recordedNotice()
        if(typed!=null) {
            // The buyer's authenticated recorded target is already exact. Don't prefetch
            // private filings/evidence just to paint a bell: read and match on explicit Open.
            typed.complaintId?.let {return buyerComplaintLink(role,it)}
            typed.complaintShipment?.let {shipment ->
                val order=typed.complaintOrder ?: return null
                if(role!="supplier") return null
                val response=try {api.supplierOrder(order)} catch(c:CancellationException){throw c} catch(_:Exception){return null}
                val actual=response.body()?.takeIf {response.isSuccessful && it.success}?.data ?: return null
                return supplierComplaintLink(role,order,shipment,actual.id,actual.subOrders.mapNotNull {it.id})
            }
            if(role!="buyer") return null
            typed.inspectionId?.let {id ->
                val order=typed.inspectionOrderId ?: return null
                val response=try {api.buyerInspection(order,id)} catch(c:CancellationException){throw c} catch(_:Exception){return null}
                val row=response.body()?.takeIf {response.isSuccessful && it.success}?.data?.inspections?.singleOrNull()
                return if(row?.id==id && row.orderId==order) "order-detail" to ("orderId="+android.net.Uri.encode(order)+"&inspectionId="+android.net.Uri.encode(id)) else null
            }
            typed.sampleId?.let {id ->
                val response=try {api.buyerSample(id)} catch(c:CancellationException){throw c} catch(_:Exception){return null}
                val exact=response.body()?.takeIf {response.isSuccessful && it.success}?.data?.samples?.singleOrNull()
                return if(exact?.id==id) "my-samples" to ("sampleId="+android.net.Uri.encode(id)) else null
            }
            val rfqId=typed.rfqId ?: return null
            val owner=com.zylod.wholesale.ui.orderdetail.parseBuyerId(SessionManager.userJson()) ?: return null
            val response=try { api.buyerRfq(rfqId) } catch(c: CancellationException){throw c} catch(_: Exception){return null}
            val current=response.body()?.takeIf {response.isSuccessful && it.success}?.data ?: return null
            if(current.id!=rfqId || current.buyerId!=owner || (typed.quoteId!=null && current.quotes.none {it.id==typed.quoteId})) return null
            return "rfq-list" to ("noticeRfqId="+android.net.Uri.encode(rfqId)+(typed.quoteId?.let { "&noticeQuoteId="+android.net.Uri.encode(it) }.orEmpty())+(typed.revision?.let { "&noticeRevision="+it }.orEmpty()))
        }
        val id = n.relatedId?.takeIf { it.isNotBlank() } ?: return null
        val system = n.type == "system" || n.type == "ticket"
        val order = n.type in setOf("order","order-update","payment","delivery")
        if (!system && !order) return null
        val result = try {
            if (system) {
                if (role == "buyer") api.buyerTicket(id) else api.supplierTicket(id)
            } else {
                if (role == "buyer") api.buyerOrder(id) else api.supplierOrder(id)
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            return null
        }
        val actual = result.body()?.takeIf { result.isSuccessful && it.success }?.data?.takeIf { it.id == id } ?: return null
        if (system) return (if (role == "buyer") "ticket-detail" else "seller-ticket-detail") to "id=$id"
        val shipment = n.relatedShipmentId
        if (shipment != null && actual.subOrders.none { it.id == shipment }) return null
        return (if (role == "buyer") "order-detail" else "seller-order-detail") to
            ("orderId=$id" + (shipment?.let { "&subOrderId=$it" } ?: ""))
    }

    fun start(query: String) {
        readJob?.cancel()
        val id = queryParam(query, "id").ifBlank { queryParam(query, "notificationId") }
        if (id.isBlank()) {
            _state.update { it.copy(phase = NotificationDetailPhase.NOT_FOUND) }
            return
        }
        _state.value = NotificationDetailUiState()
        readJob = viewModelScope.launch {
            try {
                val base = ServerConfig.resolve(appContext)
                val api = ApiClient.retrofit(base).create(NotificationDetailApi::class.java)
                val readToken = SessionManager.token()
                val response = api.detail(id)
                when {
                    response.code() == 401 || response.code() == 403 -> {
                        _state.update { it.copy(phase = NotificationDetailPhase.NEEDS_AUTH) }
                    }
                    response.code() == 404 -> {
                        _state.update { it.copy(phase = NotificationDetailPhase.NOT_FOUND) }
                    }
                    !response.isSuccessful -> {
                        _state.update {
                            it.copy(phase = NotificationDetailPhase.ERROR, errorMsg = "Could not load this notification (HTTP ${response.code()}).")
                        }
                    }
                    else -> {
                        val data = response.body()?.data
                        if (data == null || data.id != id || response.body()?.success != true) {
                            _state.update { it.copy(phase = NotificationDetailPhase.NOT_FOUND) }
                        } else {
                            val destination = verifiedDestination(data, api)
                            if (readToken == null || SessionManager.token() != readToken || ServerConfig.cached(appContext)?.trimEnd('/') != base.trimEnd('/')) {
                                _state.value = NotificationDetailUiState(phase = NotificationDetailPhase.ERROR, errorMsg = "Session changed. Reopen this notification.")
                            } else _state.value = NotificationDetailUiState(phase = NotificationDetailPhase.READY, notification = data, destination = destination)
                        }
                    }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (e: Exception) {
                _state.update { it.copy(phase = NotificationDetailPhase.ERROR, errorMsg = "Network error — check your connection and retry.") }
            }
        }
    }

    fun delete(id: String, onDeleted: () -> Unit) {
        if (_state.value.deleting || _state.value.notification?.id != id) return
        val token=SessionManager.token() ?: return
        val origin=ServerConfig.cached(appContext)?.trimEnd('/') ?: return
        _state.update { it.copy(deleting=true,deleteError=null) }
        viewModelScope.launch {
            try {
                val base=ServerConfig.resolve(appContext)
                if(base.trimEnd('/')!=origin || SessionManager.token()!=token) return@launch
                val result=ApiClient.retrofit(base).create(NotificationDetailApi::class.java).delete(id)
                if (_state.value.notification?.id!=id || SessionManager.token()!=token || ServerConfig.cached(appContext)?.trimEnd('/')!=origin) return@launch
                when {
                    noticeMutationRecorded(result.isSuccessful,result.body()?.success) -> onDeleted()
                    result.code()==404 -> _state.value=NotificationDetailUiState(phase=NotificationDetailPhase.NOT_FOUND)
                    else -> _state.update { it.copy(deleteError="The notification was not removed. Refresh and try again.") }
                }
            } catch (ce: CancellationException) { throw ce } catch (_: Exception) {
                if (_state.value.notification?.id==id) _state.update { it.copy(deleteError="Removal not verified. Reopen this notification before retrying.") }
            } finally {
                if (_state.value.notification?.id==id) _state.update { it.copy(deleting=false) }
            }
        }

    }
}

@OptIn(ExperimentalMaterial3Api::class,ExperimentalComposeUiApi::class)
@Composable
fun NotificationDetailScreen(
    onBack: (() -> Unit)?,
    openPage: (pageId: String, query: String) -> Unit,
    query: String,
) {
    val context = LocalContext.current
    val vm: NotificationDetailViewModel = viewModel(key = "native-notification-detail") {
        NotificationDetailViewModel(context.applicationContext)
    }
    val state by vm.state.collectAsStateWithLifecycle()
    LaunchedEffect(query) { vm.start(query) }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = { Text("Notification", fontWeight = FontWeight.Black, color = MaterialTheme.colorScheme.primary) },
                navigationIcon = {
                    if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Back") }
                },
                actions = {
                    if (state.phase == NotificationDetailPhase.READY) {
                        IconButton(onClick = {
                            vm.delete(state.notification?.id ?: "") { onBack?.invoke() }
                        }) { Icon(Icons.Outlined.Delete, contentDescription = "Delete notification") }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
            )
        },
    ) { padding ->
        when (state.phase) {
            NotificationDetailPhase.LOADING -> Wall(padding) {
                CircularProgressIndicator()
                Spacer(Modifier.height(12.dp))
                Text("Loading the notification…", fontSize = 12.sp)
            }
            NotificationDetailPhase.NEEDS_AUTH -> Wall(padding) {
                Text("Sign in to view notifications", fontSize = 14.sp, fontWeight = FontWeight.Black)
                Spacer(Modifier.height(6.dp))
                Text("Notifications belong to the signed-in account.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(14.dp))
                OutlinedButton(onClick = { openPage("login", "") }) { Text("Sign in", fontWeight = FontWeight.Bold) }
            }
            NotificationDetailPhase.NOT_FOUND -> Wall(padding) {
                Text("Notification not found", fontSize = 14.sp, fontWeight = FontWeight.Black)
                Spacer(Modifier.height(6.dp))
                Text("It may have been deleted or belongs to another account.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(14.dp))
                OutlinedButton(onClick = { openPage("notifications", "") }) { Text("Back to notifications", fontWeight = FontWeight.Bold) }
            }
            NotificationDetailPhase.ERROR -> Wall(padding) {
                Text(state.errorMsg ?: "", fontSize = 13.sp, color = MaterialTheme.colorScheme.error)
                Spacer(Modifier.height(12.dp))
                OutlinedButton(onClick = { vm.start(query) }) { Text("Retry", fontWeight = FontWeight.Bold) }
            }
            NotificationDetailPhase.READY -> {
                val n = state.notification ?: return@Scaffold
                Column(
                    Modifier
                        .fillMaxSize()
                        .padding(padding)
                        .verticalScroll(rememberScrollState())
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(Modifier.padding(16.dp)) {
                            n.type?.let {
                                Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.primary.copy(alpha = 0.1f)) {
                                    Text(
                                        it.replace('_', ' ').replaceFirstChar { c -> c.uppercase() },
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                    )
                                }
                                Spacer(Modifier.height(8.dp))
                            }
                            Text(n.title ?: "Notification", fontSize = 14.sp, fontWeight = FontWeight.Black)
                            Spacer(Modifier.height(6.dp))
                            Text(
                                n.message ?: "",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            n.timestamp?.let {
                                Spacer(Modifier.height(8.dp))
                                Text(it.take(19).replace('T', ' '), fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    n.recordedReference()?.forEach { fact -> Text(fact, fontSize = 13.sp) }
                    val destination = state.destination
                    if (destination != null) {
                        val (targetPage, targetQuery) = destination
                        Button(
                            onClick = { openPage(targetPage, targetQuery) },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(if(targetPage=="dispute-detail") "View my complaint" else if(targetPage=="seller-order-detail" && targetQuery.contains("subOrderId=")) "View this shipment" else if(targetPage=="order-detail" && targetQuery.contains("&inspectionId=")) "View order inspection" else if(targetPage=="my-samples") "View sample request" else if(targetPage=="rfq-list") "View current request and quotes" else "View ${targetPage.replace('-', ' ')}", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                    var confirmRemoval by androidx.compose.runtime.remember(n.id) { androidx.compose.runtime.mutableStateOf(false) }
                    if(confirmRemoval) androidx.compose.material3.AlertDialog(
                        modifier=Modifier.semantics { testTagsAsResourceId=true },
                        onDismissRequest={confirmRemoval=false}, title={Text("Remove this notification?")},
                        text={Text("This removes the message from your inbox, not the linked order or request.")},
                        dismissButton={androidx.compose.material3.TextButton(onClick={confirmRemoval=false},modifier=Modifier.testTag("notice-keep")){Text("Keep")}},
                        confirmButton={androidx.compose.material3.TextButton(onClick={confirmRemoval=false;vm.delete(n.id){onBack?.invoke()}},modifier=Modifier.testTag("notice-confirm-delete")){Text("Remove")}},
                    )
                    state.deleteError?.let { Text(it,color=MaterialTheme.colorScheme.error) }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(
                            onClick = { confirmRemoval=true },
                            enabled = !state.deleting,
                            modifier = Modifier.weight(1f).testTag("notice-delete"),
                        ) {
                            if (state.deleting) {
                                CircularProgressIndicator(Modifier.height(16.dp), strokeWidth = 2.dp)
                            } else {
                                Text("Delete", fontWeight = FontWeight.Bold)
                            }
                        }
                        OutlinedButton(
                            onClick = { openPage("notifications", "") },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("All notifications", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Wall(padding: androidx.compose.foundation.layout.PaddingValues, content: @Composable () -> Unit) {
    Box(
        Modifier
            .fillMaxSize()
            .padding(padding)
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) { content() }
    }
}
