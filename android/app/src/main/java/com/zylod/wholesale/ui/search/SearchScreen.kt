package com.zylod.wholesale.ui.search

import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items as rowItems
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.discovery.DiscoveryBasis
import com.zylod.wholesale.ui.discovery.DiscoveryProduct
import com.zylod.wholesale.ui.home.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.pages.*
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

data object SearchPageMeta : NativePageMeta() {
    override val pageId = "search-results"
    override val title = "Search"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint = "api/products"
    override val summary = "Live approved search results with exact purchase terms and paging."
    override val tabHint = "search"
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("search-history", "Search History"), NativePageLink("filter-sort", "Filter and sort"))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SearchScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, initialQuery: String = "", initialCategory: String? = null) {
    val context = LocalContext.current
    val vm: SearchViewModel = viewModel { SearchViewModel(context.applicationContext) }
    val s by vm.state.collectAsStateWithLifecycle()
    val grid = rememberLazyGridState()
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    val palette = homePalette()
    val language = LocalZylodLanguage.current
    var sortDialog by remember { mutableStateOf<SearchSort?>(null) }
    var confirmClear by remember { mutableStateOf(false) }
    LaunchedEffect(initialQuery, initialCategory) {
        vm.start(initialQuery, initialCategory)
        while (true) { vm.checkHistoryOwner(); delay(500L) }
    }
    val filterLink = {
        val query = listOf("search=" + Uri.encode(canonicalSearchQuery(s.query))) +
            listOfNotNull(s.category?.let { "category=" + Uri.encode(it) })
        openPage("filter-sort", query.joinToString("&"))
    }
    val submit = { term: String ->
        focus.clearFocus(); vm.submit(term); scope.launch { grid.scrollToItem(0) }; Unit
    }
    Scaffold(
        containerColor = palette.canvas,
        topBar = {
            Column {
                TopAppBar(
                    title = { Text(if (s.searchedQuery.isBlank()) zText("অনুসন্ধান", "Search") else zText("অনুসন্ধানের ফল", "Search results"), fontWeight = FontWeight.Bold, fontSize = 17.sp) },
                    navigationIcon = { if (onBack != null) IconButton(onClick = onBack, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, zText("ফিরে যান", "Go back"))
                    } },
                    actions = { IconButton(onClick = filterLink, modifier = Modifier.size(48.dp).testTag("search-filter-025")) { Icon(Icons.Outlined.Tune, zText("ফিল্টার", "Filter")) } },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = palette.canvas),
                )
                OutlinedTextField(
                    value = s.query, onValueChange = vm::onQueryChange, singleLine = true,
                    placeholder = { Text(zText("পণ্য, ব্র্যান্ড বা সরবরাহকারী খুঁজুন", "Search products, brands or suppliers"), fontSize = 13.sp) },
                    shape = RoundedCornerShape(12.dp),
                    leadingIcon = { IconButton(onClick = { submit(s.query) }, enabled = s.query.isNotBlank(), modifier = Modifier.size(48.dp)) { Icon(Icons.Outlined.Search, zText("খুঁজুন", "Search")) } },
                    trailingIcon = {
                        if (s.query.isNotBlank()) IconButton(onClick = { vm.onQueryChange("") }, modifier = Modifier.size(48.dp)) { Icon(Icons.Outlined.Close, zText("মুছুন", "Clear")) }
                    },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { submit(s.query) }),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp).padding(bottom = 8.dp).testTag("search-results-query"),
                )
            }
        },
        bottomBar = {
            if (s.selection.isNotEmpty()) Surface(color = palette.card) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = vm::clearComparison, modifier = Modifier.heightIn(min = 48.dp)) { Text(zText("বাদ দিন", "Clear")) }
                    Button(onClick = { openPage("product-comparison", "productIds=" + Uri.encode(s.selection.joinToString(",")) +
                        "&variantIds=" + Uri.encode(s.selectedVariants.entries.joinToString(",") { it.key + ":" + it.value })) },
                        enabled = s.selection.size >= 2 && !s.offline && !s.searching,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("search-open-compare"),
                        shape = RoundedCornerShape(12.dp)) {
                        Text(zText("তুলনা করুন", "Compare") + " (" + language.digits(s.selection.size.toString()) + ")")
                    }
                }
            }
        },
    ) { padding ->
        LazyVerticalGrid(
            columns = GridCells.Adaptive(132.dp), state = grid,
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxSize().padding(padding).testTag("design-024-search"),
        ) {
            item(span = { GridItemSpan(maxLineSpan) }, key = "header") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (s.searchedQuery.isNotBlank()) {
                        Text(zText("“", "\"") + s.searchedQuery + zText("” এর ফলাফল", "\" results"),
                            fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            rowItems(SearchSort.entries.toList()) { sort ->
                                SearchChip(sortName(sort), s.sort == sort, onClick = {
                                    if (sort.exactBasisRequired) sortDialog = sort
                                    else { vm.setSort(sort); scope.launch { grid.scrollToItem(0) } }
                                })
                            }
                        }
                        if (s.sort.exactBasisRequired) {
                            Text(zText("একই ক্রয় এককের শর্ত: ", "Comparable purchase basis: ") + (s.basis?.let { basisText(it) } ?: ""),
                                color = palette.muted, fontSize = 12.sp)
                            if (s.sort == SearchSort.PRICE_LOW) Text(zText("এ পর্যন্ত লোড হওয়া মিলের ন্যূনতম অর্ডারের মূল্য। আরও ফল আসলে ক্রম বদলাতে পারে।",
                                "Ordered by minimum-order price among matching rows loaded so far; additional results may change the order."),
                                fontSize = 12.sp, color = palette.muted)
                        }
                        if (s.categories.isNotEmpty()) LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            item { SearchChip(zText("সব ক্যাটাগরি", "All categories"), s.category == null, { vm.setCategory(null) }) }
                            rowItems(s.categories, key = { it.id }) { cat -> SearchChip(cat.name, s.category == cat.slug, { vm.setCategory(cat.slug) }) }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = { openPage("search-results-supplier", "query=" + Uri.encode(s.searchedQuery)) }, modifier = Modifier.heightIn(min = 48.dp).testTag("search-results-suppliers")) {
                                Text(zText("সরবরাহকারীর ফলাফল", "Supplier results"))
                            }
                            TextButton(onClick = filterLink, modifier = Modifier.heightIn(min = 48.dp)) { Text(zText("ফিল্টার", "Filter")) }
                        }
                    }
                    if (s.searching) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    if (s.offline || s.error) {
                        SearchMessage(if (s.offline) zText("আগের ফলাফল দেখানো হচ্ছে। সংযোগ যাচাই করে আবার চেষ্টা করুন।", "Showing previous results. Check connection and retry.")
                            else zText("অনুসন্ধান সম্পন্ন হয়নি। ফল শূন্য বলে ধরে নেওয়া হয়নি।", "The search did not complete; no empty result is assumed."))
                        TextButton(onClick = vm::refresh) { Text(zText("আবার চেষ্টা করুন", "Retry")) }
                    }
                }
            }
            if (s.searchedQuery.isBlank()) {
                if (SessionManager.token() != null) {
                    item(span = { GridItemSpan(maxLineSpan) }, key = "history") {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(zText("আপনার অনুসন্ধানের ইতিহাস", "Your search history"), Modifier.weight(1f), fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            TextButton(onClick = { confirmClear = true }, enabled = s.serverHistory.isNotEmpty() && s.deletingTerm == null) { Text(zText("সব মুছুন", "Clear all")) }
                        }
                    }
                    if (s.serverHistoryLoading) item(span = { GridItemSpan(maxLineSpan) }) { LinearProgressIndicator(modifier = Modifier.fillMaxWidth()) }
                    if (s.serverHistoryError) item(span = { GridItemSpan(maxLineSpan) }) {
                        SearchMessage(zText("ইতিহাস সিঙ্ক হয়নি।", "Could not synchronize history."))
                        TextButton(onClick = vm::refresh) { Text(zText("আবার চেষ্টা করুন", "Retry")) }
                    }
                    items(s.serverHistory, key = { "history-" + it }, span = { GridItemSpan(maxLineSpan) }) { term ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(onClick = { submit(term) }, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) { Text(term) }
                            IconButton(onClick = { vm.removeServerHistory(term) }, enabled = s.deletingTerm == null, modifier = Modifier.size(48.dp)) {
                                Icon(Icons.Outlined.Close, zText("ইতিহাস থেকে সরান", "Remove from history"))
                            }
                        }
                    }
                } else if (s.recent.isNotEmpty()) {
                    item(span = { GridItemSpan(maxLineSpan) }, key = "recent-header") {
                        Text(zText("এই ডিভাইসের সাম্প্রতিক অনুসন্ধান", "Recent searches on this device"), fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    }
                    items(s.recent, key = { "recent-" + it }, span = { GridItemSpan(maxLineSpan) }) { term ->
                        SearchChip(term, false, { submit(term) })
                    }
                }
                if (s.popular.isNotEmpty()) {
                    item(span = { GridItemSpan(maxLineSpan) }, key = "popular-header") {
                        Text(zText("সার্ভারে জনপ্রিয় অনুসন্ধান", "Popular searches recorded by the server"), fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    }
                    items(s.popular, key = { "popular-" + it }) { term -> SearchChip(term, false, { submit(term) }) }
                }
                item(span = { GridItemSpan(maxLineSpan) }, key = "hint") {
                    Text(zText("ক্যাটালগে খুঁজতে শব্দ লিখুন।", "Enter a term to search the catalog."), fontSize = 13.sp, color = palette.muted)
                }
            } else {
                items(s.visibleResults, key = { "result-" + it.row.id }) { product ->
                    ResultCard(product, s.origin, !s.searching && !s.offline, product.row.id in s.selection,
                        s.selection.size < 4 || product.row.id in s.selection,
                        open = { openPage("product-detail", "productId=" + Uri.encode(product.row.id) + (product.optionMatch?.variantId?.let { "&variantId=" + Uri.encode(it) } ?: "")) },
                        toggle = { vm.toggleComparison(product.row.id) })
                }
                item(span = { GridItemSpan(maxLineSpan) }, key = "pager") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (!s.searching && !s.error && !s.offline && s.page > 0 && s.visibleResults.isEmpty()) {
                            SearchMessage(if (s.page < s.totalPages) zText("এ পর্যন্ত মেলেনি। পরের ফল দেখুন।", "No matches in the pages checked so far.")
                                else zText("এই অনুসন্ধানে পণ্য পাওয়া যায়নি। ফিল্টার বা খোঁজার শব্দ পরিবর্তন করুন।", "No products found for this search. Change the filters or term."))
                            TextButton(onClick = filterLink) { Text(zText("ফিল্টার বদলান", "Change filters")) }
                        }
                        if (s.loadingMore) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                        if (s.appendError) SearchMessage(zText("পরের ফল লোড হয়নি। আগের ফল অক্ষত।", "Next results unavailable; previous results kept."))
                        if (s.page < s.totalPages) OutlinedButton(onClick = vm::loadMore, enabled = s.canLoadMore,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("search-results-more")) {
                            Text(if (s.appendError) zText("আবার চেষ্টা করুন", "Retry") else zText("আরও ফলাফল", "More results"))
                        }
                        if (s.page > 0) Text(language.digits(s.visibleResults.size.toString()) + " " + zText("ফল দেখানো হচ্ছে", "results shown"),
                            fontSize = 12.sp, color = palette.muted)
                    }
                }
            }
        }
    }
    sortDialog?.let { desired ->
        AlertDialog(onDismissRequest = { sortDialog = null }, title = { Text(sortName(desired)) },
            text = { Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(zText("দাম বা ন্যূনতম অর্ডার তুলনা করতে একই ক্রয় একক ও মুদ্রা বাছুন।", "Choose the same purchase basis and currency to compare prices or MOQ."))
                if (s.bases.isEmpty()) Text(zText("এ পর্যন্ত কোনো যাচাইযোগ্য একক নেই।", "No verified purchase basis found yet."))
                s.bases.forEach { basis ->
                    SearchChip(basisText(basis), s.basis == basis, onClick = {
                        sortDialog = null; vm.setSort(desired, basis); scope.launch { grid.scrollToItem(0) }
                    })
                }
            } }, confirmButton = { TextButton(onClick = { sortDialog = null }) { Text(zText("ফিরে যান", "Back")) } })
    }
    if (confirmClear) AlertDialog(onDismissRequest = { confirmClear = false }, title = { Text(zText("অনুসন্ধানের ইতিহাস মুছবেন?", "Clear search history?")) },
        text = { Text(zText("আপনার অ্যাকাউন্টের অনুসন্ধানের ইতিহাস মুছে যাবে।", "Your account's search history will be removed.")) },
        confirmButton = { TextButton(onClick = { confirmClear = false; vm.clearServerHistory() }) { Text(zText("মুছুন", "Clear")) } },
        dismissButton = { TextButton(onClick = { confirmClear = false }) { Text(zText("বাতিল", "Cancel")) } })
}
@Composable private fun sortName(sort: SearchSort) = when (sort) {
    SearchSort.MATCHES -> zText("মিলেছে • সর্বশেষ", "Matches • newest")
    SearchSort.SALES -> zText("বিক্রির ক্রম", "Recorded sales")
    SearchSort.RATING -> zText("রেটিং", "Rating")
    SearchSort.PRICE_LOW -> zText("কম মূল্য", "Lower price")
    SearchSort.MOQ_LOW -> zText("ন্যূনতম অর্ডার", "Lower MOQ")
}
@Composable private fun basisText(basis: DiscoveryBasis): String {
    val l = LocalZylodLanguage.current
    return if (basis.packQuantity != null) homeUnit(basis.orderUnit,l) + " (" + l.digits(basis.packQuantity) + " " + homeUnit(basis.baseUnit.orEmpty(),l) + ") · " + basis.currency
    else homeUnit(basis.orderUnit,l) + " · " + basis.currency
}
@Composable private fun SearchChip(label: String, selected: Boolean, onClick: () -> Unit) {
    val p = homePalette()
    Surface(onClick = onClick, shape = RoundedCornerShape(10.dp), color = if (selected) p.pink else p.card,
        border = BorderStroke(1.dp, if (selected) p.red else p.border), modifier = Modifier.heightIn(min = 48.dp)) {
        Text(label, Modifier.padding(12.dp), fontSize = 13.sp)
    }
}
@Composable private fun SearchMessage(label: String) {
    val p = homePalette()
    Surface(shape = RoundedCornerShape(12.dp), color = p.card, border = BorderStroke(1.dp,p.border), modifier = Modifier.fillMaxWidth()) {
        Text(label, Modifier.padding(14.dp), fontSize = 14.sp)
    }
}
@Composable private fun ResultCard(product: DiscoveryProduct, origin: String?, enabled: Boolean, selected: Boolean,
    canSelect: Boolean, open: () -> Unit, toggle: () -> Unit) {
    val p = homePalette()
    val l = LocalZylodLanguage.current
    val display = homeCommercialText(product.offer,l)
    val row = product.row
    val url = resolveHomeImage(row.firstImage, origin)
    Surface(shape = RoundedCornerShape(12.dp), color = p.card, border = BorderStroke(1.dp,p.border), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(6.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Surface(onClick = open, enabled = enabled, shape = RoundedCornerShape(9.dp), color = p.card,
                modifier = Modifier.fillMaxWidth().testTag("search-product-" + row.id)) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Box(Modifier.fillMaxWidth().aspectRatio(1.34f).clip(RoundedCornerShape(9.dp)).background(p.photo), contentAlignment = Alignment.Center) {
                        if (url != null) AsyncImage(model = url, contentDescription = row.name, modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                        else Icon(ZylodIcons.glyph("Package"), zText("পণ্যের ছবি নেই", "No product image"), tint = p.muted, modifier = Modifier.size(34.dp))
                    }
                    Text(row.name, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    row.supplier?.companyName?.takeIf(String::isNotBlank)?.let { Text(it, fontSize = 12.sp, color = p.muted) }
                    product.optionMatch?.let { match ->
                        Text("SKU: " + match.sku + if (match.variantId != null) " · " + match.variantName.orEmpty() + ": " + match.variantValue.orEmpty()
                            else " · " + zText("মিলেছে এমন বিকল্প বেছে নিন", "Choose a matching option"), fontSize = 12.sp)
                    }
                    Text(display.price + (display.each?.let { " / " + it } ?: ""), color = p.red, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    display.minimum?.let { Text(it, fontSize = 12.sp) }
                    display.contents?.let { Text(it, fontSize = 12.sp, color = p.muted) }
                }
            }
            OutlinedButton(onClick = toggle, enabled = enabled && canSelect, shape = RoundedCornerShape(9.dp),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("search-compare-" + row.id)) {
                Text(if (selected) zText("তুলনা থেকে বাদ", "Remove comparison") else zText("তুলনায় যোগ", "Add to compare"), fontSize = 12.sp)
            }
        }
    }
}
