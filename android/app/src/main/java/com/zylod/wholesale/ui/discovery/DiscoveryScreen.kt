package com.zylod.wholesale.ui.discovery

import android.content.Context
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items as rowItems
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material.icons.outlined.Storefront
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.home.*
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.ZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import com.zylod.wholesale.ui.pages.*
import kotlinx.coroutines.launch

internal object DiscoveryPageMeta : NativePageMeta() {
    override val pageId = "explore"
    override val title = "Explore"
    override val category = "Shopping & Products"
    override val kind = NativePageKind.PRODUCTS
    override val endpoint = "api/products"
    override val summary = "Discover real products, categories and suppliers."
    override val tabHint = ""
    override val bullets = emptyList<String>()
    override val related = listOf(NativePageLink("suppliers", "Suppliers"), NativePageLink("new-arrivals", "New arrivals"))
}
private class DiscoveryFactory(private val context: Context, private val mode: DiscoveryMode) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = DiscoveryViewModel(context, mode) as T
}
@Composable private fun discoveryTitle(mode: DiscoveryMode): String = when (mode) {
    DiscoveryMode.EXPLORE -> zText("খুঁজে দেখুন", "Explore")
    DiscoveryMode.TRENDING -> zText("জনপ্রিয় পণ্য", "Popular products")
    DiscoveryMode.NEW -> zText("নতুন পণ্য", "New arrivals")
    DiscoveryMode.CLEARANCE -> zText("স্টক শেষের অফার", "Clearance listings")
    DiscoveryMode.SEASONAL -> zText("মৌসুমি অফার", "Seasonal listings")
    DiscoveryMode.BRAND -> zText("ব্র্যান্ডসমূহ", "Brands")
    DiscoveryMode.SUPPLIERS -> zText("সরবরাহকারী আবিষ্কার", "Discover suppliers")
}
@Composable private fun discoveryIntro(mode: DiscoveryMode): String = when (mode) {
    DiscoveryMode.EXPLORE -> zText("কোন পণ্য খুঁজছেন?", "What are you looking for?")
    DiscoveryMode.TRENDING -> zText("সার্ভারে রেকর্ড করা মোট বিক্রির ক্রম। দিনের, সপ্তাহের বা মাসের র‌্যাঙ্ক প্রকাশিত নয়।",
        "Ordered by recorded sales count. Daily, weekly and monthly rankings are not published.")
    DiscoveryMode.NEW -> zText("নতুন যোগ হওয়া অনুমোদিত পণ্য", "Recently added approved products")
    DiscoveryMode.CLEARANCE -> zText("বিক্রেতার চিহ্নিত ক্লিয়ারেন্স পণ্য; রেকর্ড করা মূল্য ও পরিমাণ দেখুন।", "Seller-marked clearance listings; review recorded price and quantity.")
    DiscoveryMode.SEASONAL -> zText("সার্ভারে মৌসুমি হিসেবে চিহ্নিত পণ্য। আলাদা ক্যাম্পেইনের সময় বা ছাড় নিশ্চিত নয়।",
        "Server-marked seasonal listings. Campaign dates and discounts are not confirmed.")
    DiscoveryMode.BRAND -> zText("প্রকৃত ব্র্যান্ডের পাইকারি পণ্য", "Wholesale products by actual brand")
    DiscoveryMode.SUPPLIERS -> zText("সার্ভারের সরবরাহকারী তালিকা", "Current supplier directory")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun DiscoveryScreen(mode: DiscoveryMode, onBack: (() -> Unit)?, openPage: (String, String) -> Unit, initialQuery: String = "", supplierResults: Boolean = false) {
    val context = LocalContext.current
    val vm: DiscoveryViewModel = viewModel(key = "discovery-" + mode.name, factory = DiscoveryFactory(context.applicationContext, mode))
    val s by vm.state.collectAsStateWithLifecycle()
    val palette = homePalette()
    val grid = rememberLazyGridState()
    val scope = rememberCoroutineScope()
    var searchDraft by remember { mutableStateOf(s.filter.search.orEmpty()) }
    var brandDirectorySearch by remember { mutableStateOf("") }
    var brandDirectoryIndex by remember { mutableStateOf(0) }
    var brandDirectoryOffset by remember { mutableStateOf(0) }
    var filters by remember { mutableStateOf(false) }
    var timeWindow by remember { mutableStateOf(false) }
    var stockDetail by remember { mutableStateOf<DiscoveryProduct?>(null) }
    val showBrands = mode == DiscoveryMode.BRAND && s.filter.brand == null
    val showSuppliers = mode == DiscoveryMode.SUPPLIERS
    val showProductFilters = !showBrands && !showSuppliers
    val hasMore = if (showBrands) s.brandHasMore else s.page < s.totalPages
    val currentRowsEnabled = !s.loading && !s.stale && s.origin != null
    val back = {
        if (mode == DiscoveryMode.BRAND && s.filter.brand != null) {
            searchDraft = brandDirectorySearch
            vm.closeBrand()
            scope.launch { grid.scrollToItem(brandDirectoryIndex, brandDirectoryOffset) }
        } else onBack?.invoke()
        Unit
    }
    if (mode == DiscoveryMode.BRAND && s.filter.brand != null) BackHandler(onBack = back)
    LaunchedEffect(initialQuery) {
        if (s.page == 0 && s.filter == DiscoveryFilter()) {
            val category = com.zylod.wholesale.ui.nav.RouteOwnership.queryParam(initialQuery, "category").ifBlank { null }
            val term = com.zylod.wholesale.ui.nav.RouteOwnership.queryParam(initialQuery, "query")
                .ifBlank { com.zylod.wholesale.ui.nav.RouteOwnership.queryParam(initialQuery, "search") }.ifBlank { null }
            val brand = if (mode == DiscoveryMode.BRAND) com.zylod.wholesale.ui.nav.RouteOwnership.queryParam(initialQuery, "brand").ifBlank { null } else null
            searchDraft = term.orEmpty()
            vm.start(DiscoveryFilter(category = category, search = term, brand = brand))
        } else vm.start()
    }
    Scaffold(
        containerColor = palette.canvas,
        topBar = {
            TopAppBar(
                title = { Text(s.filter.brand ?: if (supplierResults) zText("সরবরাহকারীর ফলাফল", "Supplier results") else discoveryTitle(mode), fontWeight = FontWeight.Bold, fontSize = 17.sp) },
                navigationIcon = {
                    if (onBack != null || s.filter.brand != null) IconButton(onClick = back, modifier = Modifier.size(48.dp)) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, zText("ফিরে যান", "Go back"))
                    }
                },
                actions = {
                    if (showProductFilters) IconButton(onClick = { filters = true }, modifier = Modifier.size(48.dp).testTag("discovery-filter")) {
                        Icon(Icons.Outlined.Tune, zText("ফিল্টার", "Filter"))
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = palette.canvas),
            )
        },
    ) { insets ->
        LazyVerticalGrid(
            columns = GridCells.Adaptive(minSize = if (showSuppliers) 260.dp else 132.dp),
            state = grid, modifier = Modifier.fillMaxSize().padding(insets).testTag("discovery-" + mode.name.lowercase()),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            item(span = { GridItemSpan(maxLineSpan) }, key = "intro") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (mode in setOf(DiscoveryMode.EXPLORE, DiscoveryMode.SEASONAL, DiscoveryMode.BRAND, DiscoveryMode.SUPPLIERS)) {
                        OutlinedTextField(
                            value = searchDraft, onValueChange = { searchDraft = if (showBrands) it.take(120) else it.take(200) },
                            placeholder = { Text(if (showBrands) zText("ব্র্যান্ড খুঁজুন", "Search brands")
                                else if (showSuppliers) zText("সরবরাহকারী খুঁজুন", "Search suppliers")
                                else zText("পণ্য বা ব্র্যান্ড খুঁজুন", "Search products or brands")) },
                            singleLine = true, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth().testTag("discovery-search"),
                            trailingIcon = {
                                IconButton(onClick = {
                                    vm.start(s.filter.copy(search = com.zylod.wholesale.ui.search.canonicalSearchQuery(searchDraft).ifBlank { null }))
                                    scope.launch { grid.scrollToItem(0) }
                                }, modifier = Modifier.size(48.dp)) { Icon(Icons.Outlined.Search, zText("খুঁজুন", "Search")) }
                            },
                        )
                    }
                    Text(discoveryIntro(mode), fontWeight = FontWeight.SemiBold, color = palette.ink, fontSize = 15.sp)
                    if (mode == DiscoveryMode.EXPLORE) {
                        Surface(onClick = { openPage("suppliers", "") }, shape = RoundedCornerShape(12.dp), color = palette.card,
                            border = BorderStroke(1.dp, palette.border), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Outlined.Storefront, null, tint = palette.red)
                                Spacer(Modifier.width(8.dp))
                                Text(zText("সরবরাহকারী আবিষ্কার", "Discover suppliers"), Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.Bold)
                                Text("›")
                            }
                        }
                    }
                    if (mode == DiscoveryMode.TRENDING) {
                        TextButton(onClick = { timeWindow = true }, modifier = Modifier.heightIn(min = 48.dp)) { Text(zText("জনপ্রিয়তার সময়সীমা", "Ranking period")) }
                    }
                    if (showSuppliers) LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        rowItems(listOf("newest", "rating", "products")) { sort ->
                            val label = when (sort) {
                                "rating" -> zText("সেরা রেটিং", "Top rated")
                                "products" -> zText("বেশি পণ্য", "Most products")
                                else -> zText("সর্বশেষ", "Newest")
                            }
                            DiscoveryChip(label, s.supplierSort == sort, onClick = {
                                vm.start(s.filter, sort); scope.launch { grid.scrollToItem(0) }
                            })
                        }
                    }
                    if (showProductFilters) {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            item { DiscoveryChip(zText("সব পণ্য", "All products"), s.filter.category == null,
                                onClick = { vm.start(s.filter.copy(category = null)); scope.launch { grid.scrollToItem(0) } }) }
                            rowItems(s.categories, key = { it.id }) { category ->
                                DiscoveryChip(category.name, s.filter.category == category.slug,
                                    onClick = { vm.start(s.filter.copy(category = category.slug)); scope.launch { grid.scrollToItem(0) } })
                            }
                            item { DiscoveryChip(zText("ফিল্টার", "Filter"), s.filter.hasExactConstraints, onClick = { filters = true }) }
                        }
                        if (s.categoryError) Text(zText("বিভাগ লোড হয়নি।", "Could not load categories."), fontSize = 12.sp, color = palette.muted)
                        if (s.filter.hasExactConstraints) Text(zText("নির্দিষ্ট ক্রয় এককের ন্যূনতম অর্ডারের মূল্য অনুযায়ী ফিল্টার", "Filtered by the exact purchase basis and MOQ price"),
                            fontSize = 12.sp, color = palette.muted)
                    }
                    if (mode == DiscoveryMode.EXPLORE && s.filter.search == null) {
                        if (s.categories.isNotEmpty()) {
                            Text(zText("জনপ্রিয় ক্যাটাগরি", "Browse categories"), fontSize = 16.sp, fontWeight = FontWeight.Bold)
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                rowItems(s.categories.take(8), key = { it.id }) { category ->
                                    Surface(onClick = { category.slug?.let { openPage("category-products", "category=" + Uri.encode(it)) } },
                                        enabled = !category.slug.isNullOrBlank(), shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, palette.border),
                                        color = palette.card, modifier = Modifier.widthIn(min = 100.dp, max = 156.dp).heightIn(min = 58.dp)) {
                                        Text(category.name, Modifier.padding(12.dp), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                        if (s.suppliers.isNotEmpty()) {
                            Text(zText("নতুন সরবরাহকারী", "New suppliers"), fontSize = 16.sp, fontWeight = FontWeight.Bold)
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                rowItems(s.suppliers, key = { it.id.orEmpty() }) { supplier ->
                                    SupplierDiscoveryCard(supplier, currentRowsEnabled, openPage, Modifier.width(174.dp))
                                }
                            }
                        } else if (s.supplierPreviewError) Text(zText("সরবরাহকারীর তথ্য লোড হয়নি।", "Could not load supplier details."), fontSize = 12.sp, color = palette.muted)
                        Text(zText("নতুন পণ্য", "New products"), fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    }
                    if (s.loading) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    if (s.stale || s.error) {
                        DiscoveryMessage(if (s.stale) zText("সংযোগ পাওয়া যায়নি। আগের ফলাফল দেখানো হচ্ছে; আবার লোড করুন।", "Connection unavailable. Showing prior results; reload before opening.")
                            else zText("ফলাফল লোড হয়নি।", "Could not load results."))
                        TextButton(onClick = { vm.start() }) { Text(zText("আবার চেষ্টা করুন", "Retry")) }
                    }
                }
            }
            when {
                showBrands -> items(s.brands, key = { "brand-" + it.name.orEmpty() }) { brand ->
                    BrandCard(brand, s.origin, currentRowsEnabled, onOpen = {
                        brandDirectorySearch = searchDraft
                        brandDirectoryIndex = grid.firstVisibleItemIndex
                        brandDirectoryOffset = grid.firstVisibleItemScrollOffset
                        searchDraft = ""
                        brand.name?.let(vm::openBrand)
                        scope.launch { grid.scrollToItem(0) }
                    })
                }
                showSuppliers -> items(s.suppliers, key = { "supplier-" + it.id.orEmpty() }) { supplier ->
                    SupplierDiscoveryCard(supplier, currentRowsEnabled, openPage, Modifier.fillMaxWidth())
                }
                else -> items(s.products, key = { "product-" + it.row.id }) { product ->
                    DiscoveryProductCard(product, s.origin, currentRowsEnabled, mode == DiscoveryMode.CLEARANCE, openPage,
                        onStock = { stockDetail = product })
                }
            }
            item(span = { GridItemSpan(maxLineSpan) }, key = "pager") {
                val count = when { showBrands -> s.brands.size; showSuppliers -> s.suppliers.size; else -> s.products.size }
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!s.loading && !s.error && count == 0 && !hasMore) DiscoveryMessage(zText("মিলেছে এমন পণ্য বা রেকর্ড নেই।", "No matching records."))
                    if (!s.loading && !s.error && count == 0 && hasMore) DiscoveryMessage(zText("এ পর্যন্ত মেলেনি। পরবর্তী ফলাফল দেখুন।", "No matches in the pages checked yet. Continue to more results."))
                    if (s.appending) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    if (s.appendError) DiscoveryMessage(zText("পরের ফলাফল লোড হয়নি। আগের ফল অক্ষত আছে।", "Could not load the next results. Earlier results are kept."))
                    if (hasMore) OutlinedButton(onClick = vm::loadMore, enabled = !s.loading && !s.appending && !s.stale,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("discovery-more")) {
                        Text(if (s.appendError) zText("আবার চেষ্টা করুন", "Retry") else zText("আরও ফলাফল", "More results"))
                    }
                    if (s.page > 0) Text(LocalZylodLanguage.current.digits(count.toString()) + " " +
                        zText("রেকর্ড দেখানো হচ্ছে", "records shown"), color = palette.muted, fontSize = 12.sp)
                }
            }
        }
    }
    if (filters) DiscoveryFilterDialog(s, onClose = { filters = false }, onApply = { next ->
        filters = false; vm.start(next); scope.launch { grid.scrollToItem(0) }
    })
    if (timeWindow) AlertDialog(
        onDismissRequest = { timeWindow = false }, title = { Text(zText("জনপ্রিয়তার সময়সীমা", "Ranking period")) },
        text = { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(zText("সার্ভারে রেকর্ড করা মোট বিক্রির ক্রম", "Recorded sales count ordering"), fontWeight = FontWeight.Bold)
            listOf(zText("আজ", "Today"), zText("সপ্তাহ", "Week"), zText("মাস", "Month")).forEach {
                Text(it + " • " + zText("উপলব্ধ নয়", "Unavailable"), color = palette.muted)
            }
        } }, confirmButton = { TextButton(onClick = { timeWindow = false }) { Text(zText("ঠিক আছে", "OK")) } },
    )
    stockDetail?.let { chosen ->
        val product = s.products.firstOrNull { it.row.id == chosen.row.id }
        AlertDialog(onDismissRequest = { stockDetail = null }, title = { Text(zText("অবশিষ্ট স্টকের বিস্তারিত", "Recorded remaining stock")) },
            text = { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(product?.row?.name ?: chosen.row.name, fontWeight = FontWeight.Bold)
                if (product != null) StockLine(product) else Text(zText("বর্তমান তথ্য পাওয়া যায়নি।", "Current details unavailable."))
                Text(zText("স্টকিং তথ্য দেখানো হচ্ছে, এটি সংরক্ষিত অর্ডার বা যাচাইকৃত ছাড় নয়। পণ্যের নির্দিষ্ট ভ্যারিয়েন্ট ও বর্তমান দাম পরের পাতায় দেখুন।",
                    "Recorded stock is shown, not a reservation or verified discount. Check the exact option and current price on the product page."))
            } },
            confirmButton = { TextButton(onClick = { stockDetail = null; product?.let { openPage("product-detail", "productId=" + Uri.encode(it.row.id)) } },
                enabled = currentRowsEnabled && product != null) { Text(zText("পণ্য দেখুন", "View product")) } },
            dismissButton = { TextButton(onClick = { stockDetail = null }) { Text(zText("বন্ধ করুন", "Close")) } },
        )
    }
}

@Composable private fun DiscoveryChip(label: String, selected: Boolean, onClick: () -> Unit) {
    val palette = homePalette()
    Surface(onClick = onClick, shape = RoundedCornerShape(10.dp),
        color = if (selected) palette.pink else palette.card, border = BorderStroke(1.dp, if (selected) palette.red else palette.border),
        modifier = Modifier.heightIn(min = 48.dp)) {
        Text(label, Modifier.padding(horizontal = 12.dp, vertical = 12.dp), fontWeight = FontWeight.Medium, fontSize = 13.sp)
    }
}
@Composable private fun DiscoveryMessage(text: String) {
    val palette = homePalette()
    Surface(shape = RoundedCornerShape(12.dp), color = palette.card, border = BorderStroke(1.dp, palette.border),
        modifier = Modifier.fillMaxWidth()) { Text(text, Modifier.padding(14.dp), fontSize = 13.sp, color = palette.ink) }
}
@Composable private fun DiscoveryProductCard(
    product: DiscoveryProduct, origin: String?, enabled: Boolean, clearance: Boolean,
    openPage: (String, String) -> Unit, onStock: () -> Unit,
) {
    val p = homePalette()
    val language = LocalZylodLanguage.current
    val display = homeCommercialText(product.offer, language)
    val row = product.row
    val image = resolveHomeImage(row.firstImage, origin)
    Surface(onClick = { openPage("product-detail", "productId=" + Uri.encode(row.id) + (product.optionMatch?.variantId?.let { "&variantId=" + Uri.encode(it) } ?: "")) }, enabled = enabled,
        shape = RoundedCornerShape(12.dp), color = p.card, border = BorderStroke(1.dp, p.border),
        modifier = Modifier.fillMaxWidth().testTag("discovery-product-" + row.id)) {
        Column(Modifier.padding(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Box(Modifier.fillMaxWidth().aspectRatio(1.34f).clip(RoundedCornerShape(9.dp)).background(p.photo), contentAlignment = Alignment.Center) {
                if (image != null) AsyncImage(model = image, contentDescription = row.name, modifier = Modifier.fillMaxSize(),
                    contentScale = ContentScale.Fit)
                else Icon(ZylodIcons.glyph("Package"), zText("পণ্যের ছবি নেই", "No product image"), tint = p.muted, modifier = Modifier.size(34.dp))
            }
            Text(row.name, fontWeight = FontWeight.Bold, color = p.ink, fontSize = 14.sp)
            row.supplier?.companyName?.takeIf(String::isNotBlank)?.let { Text(it, fontSize = 12.sp, color = p.muted) }
            product.optionMatch?.let { match ->
                Text("SKU: " + match.sku + if (match.variantId != null) " · " + match.variantName.orEmpty() + ": " + match.variantValue.orEmpty()
                    else " · " + zText("বিকল্প বেছে নিন", "Choose matching option"), fontSize = 12.sp)
            }
            Text(display.price + (display.each?.let { " / " + it } ?: ""), color = p.red, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            display.minimum?.let { Text(it, fontSize = 12.sp, color = p.ink) }
            display.contents?.let { Text(it, fontSize = 12.sp, color = p.muted) }
            if (clearance) {
                StockLine(product)
                TextButton(onClick = onStock, enabled = enabled, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(zText("স্টকের বিস্তারিত", "Stock details"), fontSize = 12.sp)
                }
            }
        }
    }
}
@Composable private fun StockLine(product: DiscoveryProduct) {
    val language = LocalZylodLanguage.current
    val unit = product.offer.orderUnit?.let { homeUnit(it, language) }
    val stock = product.recordedStock
    Text(when {
        stock == null || unit == null -> zText("স্টকের তথ্য নিশ্চিত নয়", "Stock information unavailable")
        stock <= 0.0 -> zText("স্টক শেষ", "Out of stock")
        else -> zText("রেকর্ড করা স্টক: ", "Recorded stock: ") + language.digits(exactQuantityText(stock)) + " " + unit
    }, fontSize = 12.sp)
}
@Composable private fun BrandCard(brand: DiscoveryBrandDto, origin: String?, enabled: Boolean, onOpen: () -> Unit) {
    val p = homePalette()
    val language = LocalZylodLanguage.current
    Surface(onClick = onOpen, enabled = enabled, shape = RoundedCornerShape(12.dp), color = p.card, border = BorderStroke(1.dp, p.border),
        modifier = Modifier.fillMaxWidth().testTag("discovery-brand-" + brand.name)) {
        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            val image = resolveHomeImage(brand.representativeProduct?.image, origin)
            Box(Modifier.fillMaxWidth().aspectRatio(1.8f).clip(RoundedCornerShape(8.dp)).background(p.photo), contentAlignment = Alignment.Center) {
                if (image != null) AsyncImage(model = image, contentDescription = brand.representativeProduct?.name, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
                else Icon(ZylodIcons.glyph("Package"), null, tint = p.muted, modifier = Modifier.size(28.dp))
            }
            Text(brand.name.orEmpty(), fontWeight = FontWeight.Bold, fontSize = 15.sp)
            brand.representativeProduct?.categoryName?.takeIf(String::isNotBlank)?.let { Text(it, fontSize = 12.sp, color = p.muted) }
            Text(language.digits(brand.productCount.toString()) + " " + zText("পণ্য", "products"), fontSize = 12.sp)
            brand.supplierCount?.takeIf { it >= 0 }?.let { suppliers ->
                Text(language.digits(suppliers.toString()) + " " + zText("সরবরাহকারী", "suppliers"), fontSize = 12.sp, color = p.muted)
            }
        }
    }
}
@Composable private fun SupplierDiscoveryCard(row: SupplierCoreSupplierRow, enabled: Boolean, openPage: (String, String) -> Unit, modifier: Modifier) {
    val p = homePalette()
    val language = LocalZylodLanguage.current
    Surface(onClick = { row.id?.let { openPage("supplier-listing", "supplierId=" + Uri.encode(it)) } },
        enabled = enabled && row.id?.isNotBlank() == true, shape = RoundedCornerShape(12.dp), color = p.card, border = BorderStroke(1.dp, p.border),
        modifier = modifier.heightIn(min = 88.dp).testTag("discovery-supplier-" + row.id)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(row.companyName.orEmpty(), fontSize = 14.sp, fontWeight = FontWeight.Bold)
            Text(zText("সার্ভারের যাচাই: ", "Server verification: ") + when (row.verificationStatus) {
                "approved" -> zText("অনুমোদিত", "Approved")
                "pending" -> zText("বাকি", "Pending")
                "rejected" -> zText("প্রত্যাখ্যাত", "Rejected")
                else -> zText("অজানা", "Unknown")
            }, fontSize = 12.sp, color = p.muted)
            Text(language.digits(row.productCount.toString()) + " " + zText("অনুমোদিত পণ্য", "approved products"), fontSize = 12.sp)
            if (row.accountStatus == "suspended") Text(zText("অ্যাকাউন্ট স্থগিত", "Account suspended"), color = p.red, fontSize = 12.sp)
            listOfNotNull(row.city?.takeIf(String::isNotBlank), row.district?.takeIf(String::isNotBlank)).distinct().joinToString(", ").takeIf(String::isNotBlank)?.let {
                Text(it, fontSize = 12.sp, color = p.muted)
            }
        }
    }
}
@Composable private fun basisLabel(basis: DiscoveryBasis): String {
    val language = LocalZylodLanguage.current
    return if (basis.packQuantity != null) homeUnit(basis.orderUnit, language) + " (" + language.digits(basis.packQuantity) + " " +
        homeUnit(basis.baseUnit.orEmpty(), language) + ") · " + basis.currency
    else homeUnit(basis.orderUnit, language) + " · " + basis.currency
}
@Composable private fun DiscoveryFilterDialog(s: DiscoveryState, onClose: () -> Unit, onApply: (DiscoveryFilter) -> Unit) {
    var category by remember { mutableStateOf(s.filter.category) }
    var basis by remember { mutableStateOf(s.filter.basis) }
    var minimum by remember { mutableStateOf(s.filter.minPrice?.let(::exactQuantityText).orEmpty()) }
    var maximum by remember { mutableStateOf(s.filter.maxPrice?.let(::exactQuantityText).orEmpty()) }
    var quantity by remember { mutableStateOf(s.filter.maxMoq?.let(::exactQuantityText).orEmpty()) }
    var error by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose, title = { Text(zText("উদ্দেশ্য অনুযায়ী পণ্য", "Filter by purchasing need")) },
        text = {
            Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(zText("ক্যাটাগরি", "Category"), fontWeight = FontWeight.Bold)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    item { DiscoveryChip(zText("সকল", "All"), category == null, onClick = { category = null }) }
                    rowItems(s.categories, key = { it.id }) { cat ->
                        DiscoveryChip(cat.name, category == cat.slug, onClick = { category = cat.slug })
                    }
                }
                Text(zText("একই ক্রয় একক ও মুদ্রা", "Same purchase basis and currency"), fontWeight = FontWeight.Bold)
                Text(zText("এ পর্যন্ত পাওয়া একক থেকে বাছুন; দামের তুলনা ন্যূনতম অর্ডারের সম্ভাব্য মূল্য অনুযায়ী, পরিবহন অন্তর্ভুক্ত নয়।",
                    "Choose a basis found so far. Price comparison uses the eligible minimum-order price, excluding freight."), fontSize = 12.sp)
                DiscoveryChip(zText("কোনো একক নয়", "No basis"), basis == null, onClick = { basis = null; minimum = ""; maximum = ""; quantity = "" })
                s.availableBases.forEach { item -> DiscoveryChip(basisLabel(item), basis == item, onClick = { basis = item }) }
                if (s.availableBases.isEmpty()) Text(zText("যাচাইযোগ্য ক্রয় একক পাওয়া যায়নি।", "No verified purchase basis yet."), fontSize = 12.sp)
                if (basis != null) {
                    OutlinedTextField(minimum, { minimum = it }, label = { Text(zText("সর্বনিম্ন মূল্য", "Minimum price")) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth().testTag("discovery-filter-min-price"), singleLine = true)
                    OutlinedTextField(maximum, { maximum = it }, label = { Text(zText("সর্বোচ্চ মূল্য", "Maximum price")) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth().testTag("discovery-filter-max-price"), singleLine = true)
                    OutlinedTextField(quantity, { quantity = it }, label = { Text(zText("সর্বোচ্চ ন্যূনতম অর্ডার", "Maximum MOQ")) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth().testTag("discovery-filter-max-moq"), singleLine = true)
                }
                if (error) Text(zText("সঠিক ধনাত্মক সংখ্যা ও সর্বোচ্চ দুই দশমিক দিন।", "Enter positive quantities and prices with at most two decimals."), color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val low = parseWholesaleQuantity(minimum)
                val high = parseWholesaleQuantity(maximum)
                val maxQty = parseWholesaleQuantity(quantity)
                if ((minimum.isNotBlank() && low == null) || (maximum.isNotBlank() && high == null) ||
                    (quantity.isNotBlank() && maxQty == null) || (low != null && high != null && low > high)) error = true
                else onApply(s.filter.copy(category = category, basis = basis, minPrice = low, maxPrice = high, maxMoq = maxQty))
            }) { Text(zText("নির্বাচন করুন", "Apply")) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text(zText("বাতিল", "Cancel")) } },
    )
}
