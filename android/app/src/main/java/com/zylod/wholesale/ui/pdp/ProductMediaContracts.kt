package com.zylod.wholesale.ui.pdp

import java.net.URI

/** Server-supplied public media only. Empty/invalid references remain
 * unavailable; a non-video page is never treated as a decoded clip. */
internal fun productMediaUrl(raw: String?, server: String): String? {
    val value = raw?.trim()?.takeIf(String::isNotEmpty) ?: return null
    val candidate = when {
        value.startsWith("https://") || value.startsWith("http://") -> value
        value.startsWith("/") && !value.startsWith("//") && server.isNotBlank() -> server.trimEnd('/') + value
        else -> return null
    }
    val uri = runCatching { URI(candidate) }.getOrNull() ?: return null
    return candidate.takeIf { uri.scheme in setOf("http", "https") && !uri.host.isNullOrBlank() && uri.userInfo == null }
}

internal fun directProductVideo(url:String):Boolean {
    val path=runCatching { URI(url).path?.lowercase().orEmpty() }.getOrDefault("")
    return path.endsWith(".mp4") || path.endsWith(".webm")
}
