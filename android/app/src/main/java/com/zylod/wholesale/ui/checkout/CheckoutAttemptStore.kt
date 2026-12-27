package com.zylod.wholesale.ui.checkout

import android.content.Context
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.CheckoutCreatePayload
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.UUID

/** A single recoverable exact intent per verified user + endpoint. A process
 * death or ambiguous response cannot overwrite it with a new order key. */
internal class CheckoutAttemptStore(private val context: Context) {
    private val prefs get() = context.getSharedPreferences("zylod_checkout_intents_v1", Context.MODE_PRIVATE)

    suspend fun hasPending(scope: String): Boolean = withContext(Dispatchers.IO) { prefs.contains(scope) }

    suspend fun load(scope: String): Result<NativeCheckoutAttempt?> = withContext(Dispatchers.IO) {
        synchronized(lock) { runCatching { read(scope) } }
    }

    /** Commit, not apply: never send an order that cannot first be recovered. */
    suspend fun save(scope: String, attempt: NativeCheckoutAttempt): Boolean = withContext(Dispatchers.IO) {
        synchronized(lock) {
            runCatching {
                val current = read(scope)
                if (current != null) current == attempt
                else prefs.edit().putString(scope, ApiClient.json.encodeToString(NativeCheckoutAttempt.serializer(), attempt)).commit()
            }.getOrDefault(false)
        }
    }

    suspend fun clear(scope: String, key: String): Boolean = withContext(Dispatchers.IO) {
        synchronized(lock) {
            runCatching {
                val current = read(scope)
                if (current == null) true
                else if (current.key == key) prefs.edit().remove(scope).commit()
                else false
            }.getOrDefault(false)
        }
    }

    private fun read(scope: String): NativeCheckoutAttempt? {
        val raw = prefs.getString(scope, null) ?: return null
        val attempt = ApiClient.json.decodeFromString(NativeCheckoutAttempt.serializer(), raw)
        UUID.fromString(attempt.key)
        val payload = ApiClient.json.decodeFromString(CheckoutCreatePayload.serializer(), attempt.body)
        require(payload.cartItemIds == attempt.cartItemIds && attempt.cartItemIds.size in 1..50 &&
            attempt.cartItemIds.distinct().size == attempt.cartItemIds.size && payload.items.size == attempt.cartItemIds.size)
        return attempt
    }

    private companion object { val lock = Any() }
}
