package com.zylod.wholesale.ui.catalog

import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.home.homePalette
import com.zylod.wholesale.ui.home.resolveUrl
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CatalogBrowseScreen(
    categoryRequired: Boolean,
    routeQuery: String,
    onBack: (() -> Unit)?,
    openPage: (String, String) -> Unit,
) {
    val context = LocalContext.current
    val query = remember(categoryRequired, routeQuery) {
        fun one(vararg keys: String): String? = keys.firstNotNullOfOrNull {
            RouteQueryHelper.queryParam(routeQuery, it).trim().takeIf(String::isNotBlank)
        }
        BrowseCatalogQuery(category = one("category", "categorySlug", "categoryId"),
            search = one("search", "q"), brand = one("brand"), categoryRequired = categoryRequired)
    }
    val vm: CatalogBrowseViewModel = viewModel(key = "browse-" + query.cacheKey("route")) {
        CatalogBrowseViewModel(context.applicationContext)
    }
    val state by vm.state.collectAsStateWithLifecycle()
    val p = homePalette()
    LaunchedEffect(query) { vm.refresh(query) }
    val listState = rememberLazyListState()
    LaunchedEffect(listState, state.canLoadMore, state.products.size, state.loadingMore) {
        if (!state.canLoadMore || state.loadingMore) return@LaunchedEffect
        snapshotFlow {
            val info = listState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()?.index ?: -1
            last >= 0 && last >= info.totalItemsCount - 3
        }.collect { closeToEnd -> if (closeToEnd) vm.loadMore() }
    }

    Scaffold(
        containerColor = p.canvas,
        topBar = {
            TopAppBar(
                title = { Text(if (categoryRequired) "Category products" else "All products",
                    fontSize = 19.sp, fontWeight = FontWeight.Black, color = p.ink) },
                navigationIcon = {
                    if (onBack != null) IconButton(onClick = onBack) {
                        Icon(ZylodIcons.glyph("ArrowBack"), "Go back", tint = p.ink)
                    }
                },
                actions = {
                    IconButton(onClick = { openPage("search-home", "") }) {
                        Icon(ZylodIcons.glyph("Search"), "Search", tint = p.ink)
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.canvas),
            )
        },
    ) { padding ->
        BoxWithConstraints(Modifier.fillMaxSize().padding(padding).testTag("native-browse-catalog")) {
            val columns = when { maxWidth >= 760.dp -> 4; maxWidth >= 600.dp -> 3; else -> 2 }
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = if (maxWidth < 360.dp) 9.dp else 12.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                if (state.offline) item("saved-catalog") {
                    Surface(color = p.pink, shape = RoundedCornerShape(12.dp), modifier = Modifier.testTag("catalog-offline")) {
                        Text("Saved catalog for this search. Current price and stock are checked on the product page.",
                            color = p.ink, fontSize = 12.sp, modifier = Modifier.fillMaxWidth().padding(11.dp))
                    }
                }
                when {
                    state.loading && state.products.isEmpty() -> item("loading") {
                        Box(Modifier.fillMaxWidth().height(170.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = p.red)
                        }
                    }
                    state.error != null -> item("error") {
                        Surface(shape = RoundedCornerShape(14.dp), color = p.card,
                            border = BorderStroke(1.dp, p.border)) {
                            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp),
                                horizontalAlignment = Alignment.CenterHorizontally) {
                                Icon(ZylodIcons.glyph("CloudOff"), null, tint = p.muted, modifier = Modifier.size(36.dp))
                                Text(state.error.orEmpty(), color = p.ink, fontSize = 14.sp)
                                TextButton(onClick = { if (query.valid) vm.retry() else openPage("category-browser", "") }) {
                                    Text(if (query.valid) "Retry" else "Choose category", color = p.red)
                                }
                            }
                        }
                    }
                    else -> {
                        item("count") {
                            Text(if (state.offline) "${state.products.size} saved products"
                                else state.total?.let { "$it products" } ?: "${state.products.size} products",
                                fontSize = 13.sp, fontWeight = FontWeight.Bold, color = p.ink)
                        }
                        if (state.products.isEmpty()) item("empty") {
                            Surface(shape = RoundedCornerShape(14.dp), color = p.card,
                                border = BorderStroke(1.dp, p.border), modifier = Modifier.testTag("catalog-empty")) {
                                Column(Modifier.fillMaxWidth().padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                    Icon(ZylodIcons.glyph("Package"), null, tint = p.muted, modifier = Modifier.size(38.dp))
                                    Text(if (state.offline) "No saved products for this exact catalog."
                                        else "No products match this catalog right now.", fontSize = 14.sp, color = p.ink)
                                    TextButton(onClick = { openPage("category-browser", "") }) { Text("Browse categories", color = p.red) }
                                }
                            }
                        }
                        state.products.chunked(columns).forEach { row ->
                            item(key = "browse-row-" + row.first().id) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    row.forEach { BrowseProductCard(it, Modifier.weight(1f), openPage) }
                                    repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                                }
                            }
                        }
                        if (state.loadingMore) item("append") {
                            Box(Modifier.fillMaxWidth().padding(14.dp), contentAlignment = Alignment.Center) {
                                CircularProgressIndicator(Modifier.size(23.dp), color = p.red, strokeWidth = 2.dp)
                            }
                        } else if (state.appendFailed) item("append-error") {
                            OutlinedButton(onClick = vm::loadMore, modifier = Modifier.fillMaxWidth().testTag("catalog-load-more")) {
                                Icon(ZylodIcons.glyph("Refresh"), null, Modifier.size(18.dp))
                                Spacer(Modifier.width(7.dp))
                                Text("Retry loading more products")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun BrowseProductCard(product: ProductDto, modifier: Modifier, openPage: (String, String) -> Unit) {
    val p = homePalette()
    val terms = remember(product) { browseCardTerms(product) }
    val image = remember(product.firstImage) { resolveUrl(product.firstImage) }
    val open = { openPage("product-detail", "productId=" + Uri.encode(product.id)) }
    Surface(shape = RoundedCornerShape(13.dp), color = p.card, border = BorderStroke(1.dp, p.border),
        modifier = modifier.testTag("catalog-product-" + product.id)
            .clickable(role = Role.Button, onClickLabel = "View buying options for " + product.name, onClick = open)) {
        Column(Modifier.padding(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Box(Modifier.fillMaxWidth().aspectRatio(1.85f).clip(RoundedCornerShape(9.dp)).background(p.photo),
                contentAlignment = Alignment.Center) {
                if (image != null) AsyncImage(model = image, contentDescription = product.name,
                    contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
                else Icon(ZylodIcons.glyph("Package"), "No product image", tint = p.muted, modifier = Modifier.size(35.dp))
            }
            Column(Modifier.padding(horizontal = 3.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(product.name, fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold, color = p.ink,
                    minLines = 2, maxLines = 2, overflow = TextOverflow.Ellipsis)
                val subtitle = listOfNotNull(terms.packageLabel, product.supplier?.companyName, product.category?.name)
                    .distinct().joinToString(" · ")
                if (subtitle.isNotBlank()) Text(subtitle, fontSize = 10.sp, lineHeight = 13.sp, color = p.muted,
                    maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(terms.priceLabel ?: "See buying terms", color = p.red, fontSize = 14.sp,
                    lineHeight = 17.sp, fontWeight = FontWeight.Black,
                    modifier = Modifier.testTag("catalog-price-" + product.id))
                terms.minimumLabel?.let {
                    Text(it, fontSize = 10.sp, lineHeight = 13.sp, color = p.ink, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.clip(RoundedCornerShape(24.dp)).background(p.pink)
                            .padding(horizontal = 7.dp, vertical = 3.dp).testTag("catalog-moq-" + product.id))
                }
                terms.note?.let { Text(it, fontSize = 10.sp, lineHeight = 13.sp, color = p.muted) }
                Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Buying options", modifier = Modifier.weight(1f), fontSize = 10.sp, fontWeight = FontWeight.SemiBold, color = p.ink)
                    Icon(ZylodIcons.glyph("ArrowRight"), null, tint = p.red, modifier = Modifier.size(19.dp))
                }
            }
        }
    }
}
