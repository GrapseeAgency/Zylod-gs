package com.zylod.wholesale.ui.seller

/** Do not append a bare '?': Android Uri then returns a parameter whose name is "". */
internal fun sellerRouteUri(raw: String): String {
    val encoded = raw.removePrefix("?")
    return if (encoded.isEmpty()) "https://seller.invalid/" else "https://seller.invalid/?$encoded"
}
