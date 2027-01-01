package com.zylod.wholesale.ui.wishlist

import androidx.compose.runtime.Composable
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.search.AccountHistoryScreen

data object RecentlyViewedTypedPageMeta : NativePageMeta() {
    override val pageId = "recently-viewed"
    override val title = "Recently Viewed"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.WISHLIST
    override val endpoint = "api/products/recently-viewed?limit=20" // authenticated, cursor envelope
    override val summary =
        "Your real viewing history from GET api/products/recently-viewed — newest-first, " +
            "tap through to the PDP, remove one row or clear everything (owner-scoped)."
    override val tabHint = ""
    override val bullets = listOf(
        "Private, owner-bound browsing history; current public listings only.",
        "Review the exact record or full selection before removal. Recover the original receipt without clearing again.",
    )
    override val related = listOf(
        NativePageLink("wishlist", "Wishlist"),
        NativePageLink("search-results", "Search Results"),
        NativePageLink("all-products", "All Products"),
    )
}

/**
 * The "recently-viewed-products" alias — the web maps BOTH ids onto the same
 * recently-viewed-page component (chunk-misc.ts:251), so the native does the
 * same through [RecentlyViewedScreen]. The old stub meta claimed the page
 * streams "api/products?limit=20&page=1" — the whole catalog mislabeled as
 * the caller's history; this meta states the real endpoint.
 */
data object RecentlyViewedProductsTypedPageMeta : NativePageMeta() {
    override val pageId = "recently-viewed-products"
    override val title = "Recently Viewed Products"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.WISHLIST
    override val endpoint = "api/products/recently-viewed?limit=20" // authenticated, cursor envelope
    override val summary =
        "Your real viewing history from GET api/products/recently-viewed — the same rail the " +
            "recently-viewed pageId renders (the web maps both ids onto one component)."
    override val tabHint = ""
    override val bullets = listOf(
        "Private, owner-bound browsing history; current public listings only.",
        "Review the exact record or full selection before removal. Recover the original receipt without clearing again.",
    )
    override val related = listOf(
        NativePageLink("recently-viewed", "Recently Viewed"),
        NativePageLink("wishlist", "Wishlist"),
        NativePageLink("all-products", "All Products"),
    )
}

@Composable
fun RecentlyViewedScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String = "") {
    AccountHistoryScreen("viewed", onBack, openPage, query)
}
