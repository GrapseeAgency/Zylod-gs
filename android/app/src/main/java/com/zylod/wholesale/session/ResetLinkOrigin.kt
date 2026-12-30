package com.zylod.wholesale.session

import java.net.URI

/** A bearer link belongs only to the server that issued it. A custom scheme
 * carries no trustworthy HTTP origin and cannot authorize submitting it. */
internal fun resetLinkOrigin(raw: String, configured: Collection<String>): String? {
    val uri = runCatching { URI(raw) }.getOrNull() ?: return null
    if (!uri.scheme.equals("https", true) || uri.userInfo != null || uri.fragment != null || uri.port !in setOf(-1,443)) return null
    val host = uri.host?.lowercase(java.util.Locale.ROOT) ?: return null
    val origin = "https://${host}"
    return configured.firstOrNull { it.trimEnd('/').equals(origin, true) }?.trimEnd('/')
}
