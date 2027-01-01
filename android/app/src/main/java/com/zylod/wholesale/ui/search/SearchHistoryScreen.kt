package com.zylod.wholesale.ui.search

import androidx.compose.runtime.Composable

@Composable
fun SearchHistoryScreen(pageId: String, onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    if (pageId in setOf("trending-searches", "popular-searches")) PublicCategoryDiscovery(onBack, openPage)
    else AccountHistoryScreen("search", onBack, openPage, query)
}
