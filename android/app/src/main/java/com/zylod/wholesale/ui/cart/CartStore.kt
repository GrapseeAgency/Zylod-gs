package com.zylod.wholesale.ui.cart

import android.content.Context
import android.util.Log
import com.zylod.wholesale.ZylodApp
import com.zylod.wholesale.data.api.CartItemData
import com.zylod.wholesale.data.api.calculatePrice
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.ui.pdp.pdpCartScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString

/**
 * Device cache of confirmed cart rows, scoped by buyer and API origin.
 * The server owns live cart state; unscoped legacy rows are not hydrated
 * or imported. New server snapshots use a separate key from the legacy XML,
 * and the ordinary logout flow clears both local snapshots.
 */
object CartStore {

    private const val PREFS = "zylod_cart"
    private const val KEY_ITEMS = "scoped_items_v1"
    private const val KEY_OWNER = "scoped_owner_v1"
    private val ownerGate=Any()
    @Volatile private var projectedOwner:String?=null
    private val generation=java.util.concurrent.atomic.AtomicLong(0)
    private const val LOCAL_ID_PREFIX = "local-"

    data class State(val items: List<CartItemData> = emptyList())

    /** t280 4-a#2: POST /api/cart pushes in flight, keyed by merge key.
     *  The server add-route is ADDITIVE (existing + sent), so two CONCURRENT
     *  pushes of the same line double-count it into real money at checkout —
     *  e.g. the PDP's delta POST still mid-flight while a cart-entry pull's
     *  pending-row loop pushes the same local row's full quantity. One push
     *  per merge key at a time, process-wide (PDP VM and cart VM share this
     *  store). Sequential pushes remain correct: each carries the amount of
     *  its own moment, and the next pull adopts the server's truth. */
    val serverAddInFlight: MutableSet<String> =
        java.util.concurrent.ConcurrentHashMap.newKeySet()

    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    // t279 — the cold-start cart hydrate no longer runs inside object init on
    // whatever thread first touches CartStore (that was the UI thread during
    // root composition: a synchronous zylod_cart XML read + full JSON decode
    // — a StrictMode disk read on EVERY first frame, jank scaling with the
    // wholesale cart size). The flow seeds EMPTY and hydrates on Dispatchers.IO
    // from app start; the hydrate completes milliseconds before a human can
    // mutate anything, and a mutation that still wins the race is preserved
    // (persisted lines MERGE in; they never clobber non-empty state).
    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    val badgeCount: Int get() = if(currentOwner()==projectedOwner) _state.value.items.size else 0

    private fun currentOwner():String?=runCatching{ServerConfig.cached(ZylodApp.instance)?.let{pdpCartScope(it)?.storage}}.getOrNull()
    /** Old unscoped carts were not safe to hydrate across identities. Only
     * hydrate exact buyer/origin snapshots, and never race a current read. */
    init {
        ioScope.launch {
            runCatching {
                val owner=currentOwner() ?: return@runCatching
                val stamp=generation.get()
                val persisted=loadPersisted(owner)
                synchronized(ownerGate){
                    if(currentOwner()==owner&&generation.get()==stamp&&projectedOwner==null){
                        projectedOwner=owner
                        _state.value=State(persisted.filter(::isServerItem))
                    }
                }
            }.onFailure { Log.w("ZylodCart", "cart hydration unavailable") }
        }
    }
    private fun loadPersisted(owner:String):List<CartItemData> = try {
        val prefs=ZylodApp.instance.getSharedPreferences(PREFS,Context.MODE_PRIVATE)
        if(prefs.getString(KEY_OWNER,null)!=owner)emptyList()else
            prefs.getString(KEY_ITEMS,null)?.let{raw->
                ApiJson.json.decodeFromString(ListSerializer(CartItemData.serializer()),raw)
            }?:emptyList()
    }catch(_:Exception){emptyList()}
    /** Call before every local projection change. A different account/origin
     * never inherits another account's in-memory state or persisted rows. */
    private fun prepareOwner(expectedOwner:String?=null):Boolean=synchronized(ownerGate){
        val owner=currentOwner()?:return@synchronized false
        if(expectedOwner!=null&&owner!=expectedOwner)return@synchronized false
        generation.incrementAndGet()
        if(projectedOwner!=owner){projectedOwner=owner;_state.value=State()}
        true
    }
    private fun persist(items:List<CartItemData>){
        synchronized(ownerGate){
            val owner=currentOwner()?:return@synchronized
            if(projectedOwner!=owner)return@synchronized
            try{
                ZylodApp.instance.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit()
                    .putString(KEY_OWNER,owner)
                    .putString(KEY_ITEMS,ApiJson.json.encodeToString(ListSerializer(CartItemData.serializer()),items.filter(::isServerItem)))
                    .apply()
            }catch(_:Exception){/* Current cart is always re-read from server. */}
        }
    }

    /** cart-store.ts addItem — merge by productId::variantId, recompute tier price. */
    fun addItem(item: CartItemData): CartItemData {
        // t229 LAST-RESORT MONEY WALL (web cart-store.ts t197 parity): the cart
        // is account-scoped. The PDP wall (t201/t214) already routes guests to
        // the native login screen BEFORE this runs, but any future call site
        // that forgets the wall can no longer silently grow a guest cart —
        // a logged-out write is refused outright (no state mutation, no
        // persistence). The untouched argument is returned so the caller's
        // signature holds; no "Added" state can ever be observed for guests.
        if (SessionManager.token() == null || !prepareOwner()) return item
        val existing = _state.value.items.firstOrNull { it.mergeKey == item.mergeKey }
        if (existing != null) {
            val newQuantity = maxOf(java.math.BigDecimal.valueOf(existing.quantity).add(java.math.BigDecimal.valueOf(item.quantity)).toDouble(), item.moq)
            val newPrice = calculatePrice(item, newQuantity)
            val updated = existing.copy(
                quantity = newQuantity,
                totalPrice = newPrice,
                unitPrice = if (newQuantity > 0) newPrice / newQuantity else existing.unitPrice,
            )
            _state.update { s -> s.copy(items = s.items.map { if (it.mergeKey == item.mergeKey) updated else it }) }
            persist(_state.value.items)
            return updated
        }
        val adjustedQuantity = maxOf(item.quantity, item.moq)
        val adjustedPrice = calculatePrice(item, adjustedQuantity)
        val stored = item.copy(
            id = LOCAL_ID_PREFIX + System.nanoTime(),
            quantity = adjustedQuantity,
            totalPrice = adjustedPrice,
            unitPrice = if (adjustedQuantity > 0) adjustedPrice / adjustedQuantity else item.unitPrice,
        )
        _state.update { s -> s.copy(items = s.items + stored) }
        persist(_state.value.items)
        return stored
    }

    /** Adopt a confirmed server line without inventing a pending local add.
     * A POST response's real ID/merged quantity prevents replaying an
     * additive request on a later cart refresh. Other merge keys are kept. */
    fun upsertServerLine(item: CartItemData,expectedOwner:String?=null) = synchronized(ownerGate) {
        if (SessionManager.token() == null || !isServerItem(item) || !prepareOwner(expectedOwner)) return@synchronized
        _state.update { state ->
            val index = state.items.indexOfFirst { it.mergeKey == item.mergeKey }
            if (index < 0) state.copy(items = state.items + item)
            else state.copy(items = state.items.mapIndexed { i, row -> if (i == index) item else row })
        }
        persist(_state.value.items)
    }

    fun removeItem(itemId: String) = removeItems(setOf(itemId))

    /** A confirmed selected checkout consumes only its own server row IDs.
     * The server already removed them; do not delete or clear other lines. */
    fun removeItems(itemIds: Set<String>) = synchronized(ownerGate) {
        if(!prepareOwner())return@synchronized
        _state.update { s -> s.copy(items = s.items.filterNot { it.id in itemIds }) }
        persist(_state.value.items)
    }

    /** cart-store.ts updateQuantity — tier price recomputed for the new qty. */
    fun updateQuantity(itemId: String, quantity: Double): CartItemData? {
        if(!prepareOwner())return null
        val item = _state.value.items.firstOrNull { it.id == itemId } ?: return null
        val newPrice = calculatePrice(item, quantity)
        val updated = item.copy(
            quantity = quantity,
            totalPrice = newPrice,
            unitPrice = if (quantity > 0) newPrice / quantity else item.unitPrice,
        )
        _state.update { s -> s.copy(items = s.items.map { if (it.id == itemId) updated else it }) }
        persist(_state.value.items)
        return updated
    }

    /** Replaces local state with the authoritative server cart merge result. */
    fun replaceItems(items: List<CartItemData>,expectedOwner:String?=null) = synchronized(ownerGate) {
        if(!prepareOwner(expectedOwner))return@synchronized
        val actual=items.filter(::isServerItem)
        _state.update { s -> s.copy(items = actual) }
        persist(actual)
    }

    fun clear() {
        synchronized(ownerGate){
            generation.incrementAndGet()
            projectedOwner=null
            _state.value=State()
            try{ZylodApp.instance.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().remove(KEY_ITEMS).remove(KEY_OWNER).remove("items").apply()}
            catch(_:Exception){/* Logout must still clear memory. */}
        }
    }

    fun isServerItem(item: CartItemData): Boolean = !item.id.startsWith(LOCAL_ID_PREFIX)

    /** Shared Json for cart persistence (same settings as ApiClient.json). */
    private object ApiJson {
        val json = com.zylod.wholesale.data.api.ApiClient.json
    }
}
