package com.zylod.wholesale.ui.notifications

import android.content.Context
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.Pagination
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.session.SessionManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.Query

/**
 * t233 — native Notifications (SPA pageIds "notifications" (the web rail's
 * pageId), "notifications-page" and "notification-center" all land here).
 * t278 — the feed grew up to the web page's full contract:
 *
 * Wire contract (src/app/api/notifications/route.ts): GET api/notifications
 * — AUTHENTICATED — returns
 *   { success, data: [{id,type,title,message,timestamp,isRead,
 *     relatedId,relatedShipmentId,relatedPaymentId,…}],
 *     unreadCount, pagination { page, limit, total, totalPages } }
 * plus `types` (order|payment|promotion|system|chat|review|delivery) and
 * `unreadOnly` filters, which the in-screen filter chips drive.
 *
 *  - PAGINATION: page/limit=20 with keyed-dedup append (RfqListViewModel
 *    loadMore convention) — the old client fetched page 1 forever and
 *    silently dropped the pagination block, so a user with >20
 *    notifications could never see the older ones.
 *  - MARK-READ (web notifications-page.tsx:191-207 parity): a row tap
 *    fire-and-forgets PATCH {id} with the OPTIMISTIC isRead flip +
 *    unreadCount decrement; "Mark all read" does PATCH {markAll:true}.
 *    The web never reverts on a failed PATCH (read-state is best-effort,
 *    navigation must never block) — same here.
 *  - DEEP LINKS (web targetFor :156-189 parity): a notification carrying a
 *    real relatedId opens its TARGET (order / product / delivery / ticket)
 *    instead of the generic detail card — see [openTarget].
 */
@Serializable
data class NativeNotificationDto(
    val id: String,
    val type: String? = null,
    val title: String? = null,
    val message: String? = null,
    val timestamp: String? = null,
    val isRead: Boolean = false,
    val relatedId: String? = null,
    val relatedShipmentId: String? = null,
    val relatedPaymentId: String? = null,
    val rfqRevisionTarget: JsonElement? = null,
    val rfqOutcome: JsonElement? = null,
    val serviceTarget: JsonElement? = null,
    val complaintTarget: JsonElement? = null,
)

/** A typed relation is never a generic ticket/order. The recorded notice
 * describes the event; it does not claim the referenced revision is current. */
internal data class NoticeReference(val facts: List<String>, val rfqId: String?=null, val quoteId: String?=null, val revision: Int?=null, val sampleId:String?=null, val inspectionId:String?=null, val inspectionOrderId:String?=null, val complaintId:String?=null, val complaintOrder:String?=null, val complaintShipment:String?=null)
internal fun NativeNotificationDto.recordedReference(): List<String>? = recordedNotice()?.facts

internal fun NativeNotificationDto.recordedNotice(): NoticeReference? {
    val targets = listOf("revision" to rfqRevisionTarget, "outcome" to rfqOutcome,
        "service" to serviceTarget, "complaint" to complaintTarget).filter { it.second != null && it.second != JsonNull }
    if (targets.isEmpty()) return null
    val unknown = NoticeReference(listOf("No exact destination available for this notification."))
    if (targets.size != 1) return unknown
    val (type, raw) = targets.single()
    val obj = raw as? JsonObject ?: return unknown
    fun field(key: String): String? = (obj[key] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
    fun revision(): Int? = (obj["revision"] as? JsonPrimitive)?.takeUnless { it.isString }?.content?.toIntOrNull()?.takeIf { it >= 0 }
    val evidence = field("evidence")
    when (type) {
        "revision" -> {
            val rfq = field("rfqId") ?: return unknown
            if (evidence == "legacy_exact_request") return NoticeReference(listOf("RFQ: $rfq"),rfqId=rfq)
            val quote = field("quoteId") ?: return unknown
            val rev = revision() ?: return unknown
            val request = field("revisionRequestId") ?: return unknown
            val event = field("event")?.takeIf { it in setOf("requested","declined","revised") } ?: return unknown
            if (evidence != "recorded") return unknown
            return NoticeReference(listOf("RFQ: $rfq", "Quote: $quote", "Recorded revision: $rev", "Revision request: $request", "Recorded event: $event"),rfq,quote,rev)
        }
        "outcome" -> {
            val rfq = field("rfqId") ?: return unknown
            val quote = field("quoteId") ?: return unknown
            val rev = revision() ?: return unknown
            val reason = field("reason")
            if (!(field("status") == "accepted" && reason == "accepted" ||
                  field("status") == "rejected" && reason in setOf("declined","not_selected"))) return unknown
            return NoticeReference(listOf("RFQ: $rfq", "Quote: $quote", "Recorded revision: $rev", "Decision: ${reason?.replace('_',' ')}"),rfq,quote,rev)
        }
    }
    if (evidence !in setOf("recorded","legacy_exact_reference")) return unknown
    val id = field("id")
    val order = field("orderId")
    val shipment = field("shipmentId")
    return when {
        type == "service" && field("kind") == "sample" && id != null -> NoticeReference(listOf("Sample request: $id"),sampleId=id)
        type == "service" && field("kind") == "inspection" && id != null && order != null -> NoticeReference(listOf("Inspection: $id", "Order: $order"),inspectionId=id,inspectionOrderId=order)
        type == "complaint" && field("kind") == "complaint" && id != null && order==null && shipment==null -> NoticeReference(listOf("Complaint: $id"),complaintId=id)
        type == "complaint" && field("kind") == "shipment" && id==null && order != null && shipment != null -> NoticeReference(listOf("Shipment: $shipment", "Order: $order"),complaintOrder=order,complaintShipment=shipment)
        else -> unknown
    }
}

@Serializable
data class NotificationsEnvelope(
    val success: Boolean = false,
    val data: List<NativeNotificationDto> = emptyList(),
    val unreadCount: Int = 0,
    val pagination: Pagination? = null,
    val error: String? = null,
)

/** PATCH api/notifications body — { id } | { markAll: true }. */
@Serializable
data class MarkReadBody(
    val id: String? = null,
    val markAll: Boolean? = null,
)

@Serializable
data class MarkReadResponse(
    val success: Boolean = false,
    val error: String? = null,
)

internal fun noticeMutationRecorded(successfulStatus: Boolean, successBody: Boolean?) = successfulStatus && successBody == true

interface NotificationsApi {
    @GET("api/notifications")
    suspend fun notifications(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 20,
        @Query("unreadOnly") unreadOnly: Boolean = false,
        @Query("types") types: String? = null,
    ): Response<NotificationsEnvelope>

    @PATCH("api/notifications")
    suspend fun markRead(@Body body: MarkReadBody): Response<MarkReadResponse>
}

data class NotificationsUiState(
    val loading: Boolean = true,
    val needsAuth: Boolean = false,
    val notifications: List<NativeNotificationDto> = emptyList(),
    val unreadCount: Int = 0,
    val unreadOnly: Boolean = false,
    /** Server pagination — drives the Load-more affordance + honest meta line. */
    val page: Int = 1,
    val totalPages: Int = 1,
    val total: Int = 0,
    val loadingMore: Boolean = false,
    val offline: Boolean = false,
    val error: String? = null,
    val markingAll: Boolean = false,
    val readMessage: String? = null,
) {
    val canLoadMore: Boolean get() = page < totalPages && !loadingMore
}

@Serializable
private data class NotificationsSnapshot(
    val notifications: List<NativeNotificationDto> = emptyList(),
    val unreadCount: Int = 0,
    val page: Int = 1,
    val totalPages: Int = 1,
    val total: Int = 0,
    val scope: String = "",
    val unreadOnly: Boolean = false,
)

class NotificationsViewModel(private val appContext: Context) : ViewModel() {

    private val _state = MutableStateFlow(NotificationsUiState())
    val state: StateFlow<NotificationsUiState> = _state.asStateFlow()

    private var visibleScope: String? = null
    private fun scope(base: String? = ServerConfig.cached(appContext)): String? {
        val token = SessionManager.token()?.takeIf { it.isNotBlank() } ?: return null
        val origin = base?.trimEnd('/')?.takeIf { it.isNotBlank() } ?: return null
        return java.security.MessageDigest.getInstance("SHA-256")
            .digest((origin + "\u0000" + token).toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it.toInt() and 255) }
    }
    private fun discardChangedScope() {
        if (visibleScope != null && visibleScope != scope()) {
            visibleScope = null
            _state.value = NotificationsUiState()
        }
    }
    private fun client(base: String) = ApiClient.retrofit(base).create(NotificationsApi::class.java)
    private var fetchJob: Job? = null

    /** Entry pull / retry (t208 parity: called on EVERY entry). */
    fun refresh() {
        discardChangedScope()
        if (SessionManager.token() == null) {
            _state.value = NotificationsUiState(loading = false, needsAuth = true)
            return
        }
        fetchJob?.cancel()
        val hasData = _state.value.notifications.isNotEmpty()
        _state.update { it.copy(loading = !hasData, error = null, needsAuth = false) }
        fetchJob = viewModelScope.launch { fetch(page = 1, replace = true) }
    }

    fun toggleUnreadOnly() {
        discardChangedScope()
        fetchJob?.cancel()
        _state.value = NotificationsUiState(unreadOnly = !_state.value.unreadOnly)
        fetchJob = viewModelScope.launch { fetch(page = 1, replace = true) }
    }

    /** Append the next page (keyed dedup — server-side createdAt ordering can reshuffle rows). */
    fun loadMore() {
        discardChangedScope()
        val s = _state.value
        if (s.loading || s.loadingMore || s.needsAuth || s.offline) return
        if (s.page >= s.totalPages) return
        _state.update { it.copy(loadingMore = true) }
        fetchJob = viewModelScope.launch { fetch(page = s.page + 1, replace = false) }
    }

    private val readJobs = mutableSetOf<String>()
    /** Keep the last verified feed visible. Both read count and filtered rows
     * are refreshed from their source only after PATCH actually succeeds. */
    fun markRead(id: String) {
        if (_state.value.notifications.none { it.id==id && !it.isRead }) return
        mark(MarkReadBody(id=id),id)
    }

    fun markAllRead() {
        if (_state.value.unreadCount<=0 || _state.value.offline) return
        mark(MarkReadBody(markAll=true),"all")
    }

    private fun mark(body: MarkReadBody, key: String) {
        val expected=scope() ?: return
        if(expected!=visibleScope || !readJobs.add(key)) return
        _state.update { it.copy(readMessage=null,markingAll=it.markingAll || body.markAll==true) }
        viewModelScope.launch {
            try {
                val base=ServerConfig.resolve(appContext)
                if(scope(base)!=expected) return@launch
                val response=client(base).markRead(body)
                if(scope()!=expected) return@launch
                if (noticeMutationRecorded(response.isSuccessful,response.body()?.success)) {
                    refresh()
                } else _state.update { it.copy(readMessage="The server did not confirm the read status. Refresh and try again.") }
            } catch (ce: CancellationException) { throw ce } catch (_: Exception) {
                if(scope()==expected) _state.update { it.copy(readMessage="Read status not verified. Refresh your feed when connected.") }
            } finally {
                readJobs.remove(key)
                if(body.markAll==true && scope()==expected) _state.update { it.copy(markingAll=false) }
            }
        }
    }

    /**
     * Deep-link target for a row tap (web notifications-page.tsx targetFor
     * :156-189 parity): a notification that carries a real relatedId opens
     * its TARGET directly (order / product / shipment / ticket) instead of
     * the generic detail card.
     */
    fun openTarget(n: NativeNotificationDto): Pair<String, String> {
        val relatedId = n.relatedId?.takeIf(String::isNotBlank)
        // t280 4-b#2: the web's notification-detail page reads pageParams.id
        // (generic-info notification-detail + GET api/notifications/{id}); the
        // old `notificationId=` param name never matched, so even the webview
        // fallback rendered a param-less detail card.
        if (n.recordedReference() != null || n.type in setOf("system", "order", "payment", "order-update", "delivery") || relatedId == null) return "notification-detail" to "id=${n.id}"
        return when (n.type?.trim()?.lowercase()) {
            "price_drop", "back_in_stock", "promotion" -> "product-detail" to "productId=$relatedId"
            // The messages route sends type 'chat' with relatedEntityId = the
            // CONVERSATION id (verified live) — the native chat-detail reads
            // conversationId= directly, so the tap lands on the real thread.
            // (The web's targetFor has no 'chat' case and falls to its generic
            // detail card — this is a deliberate native improvement.)
            "chat" -> "chat-detail" to "conversationId=$relatedId"
            else -> "notification-detail" to "id=${n.id}"
        }
    }

    private suspend fun fetch(page: Int, replace: Boolean) {
        try {
            val baseUrl = ServerConfig.resolve(appContext)
            val client = client(baseUrl)
            val contextKey = scope(baseUrl) ?: return refresh()
            val filter = _state.value.unreadOnly
            val response = client.notifications(page = page, unreadOnly = filter)
            if (contextKey != scope() || filter != _state.value.unreadOnly) return refresh()
            discardChangedScope()
            if (response.code() == 401) {
                // Session died between tabs — the honest state, not an error.
                _state.value = NotificationsUiState(loading = false, needsAuth = true)
                return
            }
            val envelope = response.body()
            val rows = envelope?.takeIf { it.success }?.data.orEmpty()
            if (envelope == null || (!envelope.success && rows.isEmpty())) {
                degrade("Server error — notifications are temporarily unavailable.")
                return
            }
            val merged = if (replace) rows else {
                val seen = _state.value.notifications.mapTo(HashSet()) { it.id }
                _state.value.notifications + rows.filter { seen.add(it.id) }
            }
            visibleScope = contextKey
            _state.value = NotificationsUiState(
                loading = false,
                notifications = merged,
                unreadCount = envelope.unreadCount,
                unreadOnly = _state.value.unreadOnly,
                page = envelope.pagination?.page ?: page,
                totalPages = envelope.pagination?.totalPages?.takeIf { it > 0 } ?: 1,
                total = envelope.pagination?.total ?: merged.size,
                loadingMore = false,
                offline = false,
            )
            withContext(Dispatchers.IO) {
                runCatching {
                    val snapshot = NotificationsSnapshot(
                        scope = contextKey, unreadOnly = filter,
                        notifications = merged,
                        unreadCount = envelope.unreadCount,
                        page = envelope.pagination?.page ?: page,
                        totalPages = envelope.pagination?.totalPages?.takeIf { it > 0 } ?: 1,
                        total = envelope.pagination?.total ?: merged.size,
                    )
                    val raw = ApiClient.json.encodeToString(NotificationsSnapshot.serializer(), snapshot)
                    appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, raw).apply()
                }.onFailure { Log.w(TAG, "notifications cache write failed: ${it.message}") }
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (e: Exception) {
            Log.w(TAG, "notifications refresh failed: ${e.message}")
            degrade("Network error — check your connection and retry.")
        }
    }

    private suspend fun degrade(message: String) {
        discardChangedScope()
        val contextKey = scope()
        val inMemory = _state.value.notifications
        if (inMemory.isNotEmpty() && contextKey != null && contextKey == visibleScope) {
            _state.update { it.copy(loading = false, loadingMore = false, offline = true, error = null) }
            return
        }
        val saved = withContext(Dispatchers.IO) { readSnapshot() }
        if (saved != null && saved.notifications.isNotEmpty() && contextKey != null && contextKey == scope() && saved.scope == contextKey && saved.unreadOnly == _state.value.unreadOnly) {
            visibleScope = contextKey
            _state.value = NotificationsUiState(
                loading = false,
                notifications = saved.notifications,
                unreadCount = saved.unreadCount,
                unreadOnly = _state.value.unreadOnly,
                page = saved.page,
                totalPages = saved.totalPages,
                total = saved.total,
                offline = true,
            )
        } else {
            _state.value = _state.value.copy(loading = false, loadingMore = false, error = message)
        }
    }

    private fun readSnapshot(): NotificationsSnapshot? = runCatching {
        val raw = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            ?: return null
        ApiClient.json.decodeFromString(NotificationsSnapshot.serializer(), raw)
    }.onFailure { Log.w(TAG, "notifications cache read failed: ${it.message}") }.getOrNull()

    private companion object {
        const val TAG = "ZylodNotifications"
        const val PREFS = "zylod_config"
        const val KEY = "native_notifications_cache"
    }
}
