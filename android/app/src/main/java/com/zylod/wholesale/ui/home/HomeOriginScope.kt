package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.ApiEnvelope
import java.security.MessageDigest

internal fun normalizeHomeOrigin(base: String): String = base.trimEnd('/')

/** The v2 prefix prevents the former unscoped disk cache from being read. */
internal fun homeCacheKey(base: String): String = "native_home_v2_" +
    MessageDigest.getInstance("SHA-256").digest(normalizeHomeOrigin(base).toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }

/** One refresh owns a catalog origin. The same origin on a newer generation
 * is also a different request; previous results and writes must not win. */
internal class HomeOriginScope {
    @Volatile var generation: Int = 0
        private set
    @Volatile var base: String? = null
        private set

    fun begin(): Int = ++generation

    fun bind(attempt: Int, resolved: String?): Boolean {
        if (attempt != generation) return false
        base = resolved?.let(::normalizeHomeOrigin)
        return true
    }

    fun accepts(attempt: Int, resolved: String): Boolean =
        attempt == generation && normalizeHomeOrigin(resolved) == base
}

/** Only a successful, present catalog array can establish a known result.
 * A valid zero-row response stays empty; malformed all-blank rows don't. */
internal fun <T> knownHomeRows(envelope: ApiEnvelope<List<T>>?, identity: (T) -> Pair<String, String>): List<T>? {
    val rows = envelope?.data?.takeIf { envelope.success } ?: return null
    val valid = rows.filter { row -> identity(row).let { it.first.isNotBlank() && it.second.isNotBlank() } }
    if (rows.isNotEmpty() && valid.isEmpty()) return null
    return valid.distinctBy { identity(it).first }
}

/** Relative catalog media belongs to the same origin as its row, not to
 * whichever endpoint another app screen happened to resolve afterward. */
internal fun resolveHomeImage(raw: String?, base: String?): String? {
    val path = raw?.takeIf(String::isNotBlank) ?: return null
    if (path.startsWith("https://") || path.startsWith("http://")) return path
    val bound = base?.takeIf(String::isNotBlank) ?: return null
    return normalizeHomeOrigin(bound) + "/" + path.trimStart('/')
}
