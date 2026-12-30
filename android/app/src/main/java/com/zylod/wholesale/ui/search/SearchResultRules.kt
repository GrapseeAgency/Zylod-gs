package com.zylod.wholesale.ui.search

import com.zylod.wholesale.ui.discovery.DiscoveryBasis
import com.zylod.wholesale.ui.discovery.DiscoveryProduct
import com.zylod.wholesale.ui.discovery.basis
import com.zylod.wholesale.data.api.parseWholesaleQuantity
import java.text.Normalizer

/** Do not fuzzy-substitute partial input or guess translated product names.
 * Keep the entire exact term passed to the verified server alias/search rail. */
internal fun canonicalSearchQuery(raw: String): String =
    Normalizer.normalize(raw.trim().replace(Regex("[\\s\\p{Zs}]+"), " "), Normalizer.Form.NFC).take(200)

internal enum class SearchSort(val field: String, val order: String, val exactBasisRequired: Boolean = false) {
    MATCHES("createdAt","desc"), SALES("soldCount","desc"), RATING("ratingAvg","desc"),
    PRICE_LOW("createdAt","desc",true), MOQ_LOW("moq","asc",true)
}

/** Price order is deliberately only a sort of results already retrieved for a
 * single exact currency / purchasing unit / bundle content. Do not call it a
 * catalog-wide "cheapest" result before all matching pages were checked. */
internal fun rankedSearchRows(products: List<DiscoveryProduct>, sort: SearchSort, basis: DiscoveryBasis?): List<DiscoveryProduct> {
    if (!sort.exactBasisRequired) return products
    if (basis == null) return emptyList()
    val comparable = products.filter { it.basis() == basis }
    return when (sort) {
        SearchSort.PRICE_LOW -> comparable.filter { it.offer.price != null }
            .sortedWith(compareBy<DiscoveryProduct> { it.offer.price }.thenBy { it.row.id })
        SearchSort.MOQ_LOW -> comparable.filter { it.offer.minimumQuantity?.let(::parseWholesaleQuantity) != null }
            .sortedWith(compareBy<DiscoveryProduct> { it.offer.minimumQuantity?.let(::parseWholesaleQuantity) }.thenBy { it.row.id })
        else -> comparable
    }
}
