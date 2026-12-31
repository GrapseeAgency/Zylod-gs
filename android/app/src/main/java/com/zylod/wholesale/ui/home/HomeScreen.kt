package com.zylod.wholesale.ui.home

import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.zylod.wholesale.R
import com.zylod.wholesale.data.api.BannerDto
import com.zylod.wholesale.data.api.CategoryDto
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.apiQty
import com.zylod.wholesale.data.session.SessionManager
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText
import java.util.Locale

data object HomePageMeta : NativePageMeta() {
    override val pageId = "home"
    override val title = "Zylod"
    override val category = "Storefront"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = null
    override val summary = "Native buyer-first Home with live search, default delivery address, real categories, available deals, and paginated wholesale products."
    override val tabHint = "home"
    override val bullets = listOf(
        "Live search suggestions, barcode scanner, notifications and messages.",
        "Category rail uses actual catalog entries; All and More open real catalog destinations.",
        "Product photos, unit prices and MOQ are from the API, and the heart uses the authenticated wishlist.",
        "Buying-options shortcuts lead to native product detail so the real SKU, MOQ, stock and tier checks apply.",
        "Cached public catalog is available offline, but private address/wishlist state is not cached in Home.",
    )
    override val related = listOf(NativePageLink("category-browser", "Categories"), NativePageLink("flash-deals", "Deals"), NativePageLink("cart", "Cart"))
}

@Composable
fun HomeScreen(onBack: (() -> Unit)?, openPage: (pageId: String, query: String) -> Unit) {
    val context = LocalContext.current
    val vm: HomeViewModel = viewModel { HomeViewModel(context.applicationContext) }
    val state by vm.state.collectAsStateWithLifecycle()
    val expiredTick by SessionManager.expiredTick.collectAsStateWithLifecycle()
    LaunchedEffect(expiredTick) { vm.refresh() }
    LaunchedEffect(state.feedback) {
        state.feedback?.let { Toast.makeText(context, it, Toast.LENGTH_SHORT).show(); vm.dismissFeedback() }
    }
    HomeContent(state, vm::onHomeSearchQueryChange, vm::loadMore, vm::refresh,
        onToggleWish = { id -> if (SessionManager.token() == null) openPage("login", "") else vm.toggleWishlist(id) },
        openPage = openPage)
}

@Composable
internal fun HomeContent(
    state: HomeUiState, onSearchQueryChange: (String) -> Unit, onLoadMore: () -> Unit,
    onRetry: () -> Unit, onToggleWish: (String) -> Unit, openPage: (String, String) -> Unit,
) {
    val p = homePalette()
    val listState = rememberLazyListState()
    LaunchedEffect(listState, state.canLoadMore, state.products.size) {
        if (state.canLoadMore) snapshotFlow {
            val info = listState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()?.index ?: -1
            last >= 0 && last >= info.totalItemsCount - 3
        }.collect { if (it) onLoadMore() }
    }
    ProvideTextStyle(LocalTextStyle.current.copy(letterSpacing = 0.sp)) {
    BoxWithConstraints(Modifier.fillMaxSize().background(p.canvas).testTag("zylod-home")) {
        val narrow = maxWidth < 380.dp
        val compact = narrow || maxHeight < 690.dp
        val tightFold = homeTightProductFold(maxWidth.value,maxHeight.value,LocalDensity.current.fontScale)
        val columns = homeProductColumns(maxWidth.value,LocalDensity.current.fontScale)
        val inset = if (maxWidth < 360.dp) 14.dp else 16.dp
        LazyColumn(state = listState, modifier = Modifier.fillMaxSize().testTag("home-stream"),
            contentPadding = PaddingValues(horizontal = inset, vertical = if (compact) 6.dp else 8.dp),
            verticalArrangement = Arrangement.spacedBy(if(tightFold) 3.dp else if (compact) 5.dp else 7.dp)) {
            item(key = "brand") { HomeHeaderRow(state.unreadNotifications, openPage, narrow) }
            item(key = "delivery") { DeliveryWholesaleRow(state.deliveryDistricts, state.deliveryGeneration, openPage, narrow) }
            item(key = "search") { HomeSearchSection(state.searchQuery, state.suggestions, state.suggestionsLoading, onSearchQueryChange, openPage, narrow, state.catalogOrigin) }
            if (state.offline) item(key = "offline") {
                Surface(color = p.pink, shape = RoundedCornerShape(10.dp)) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(zText("ক্যাটালগের তথ্য পুরনো হতে পারে","Catalog may be out of date"), color = p.ink, fontSize = 12.sp, modifier = Modifier.weight(1f))
                        Box(Modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).testTag("home-offline-retry")
                            .clickable(role = Role.Button, onClick = onRetry), contentAlignment = Alignment.Center) {
                            Text(zText("আবার চেষ্টা করুন","Retry"), color = p.red, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                    }
                }
            }
            if (state.categories.isNotEmpty()) item(key = "categories") { HomeCategoryRail(state.categories, openPage, narrow) }
            if (!state.offline && (state.banners.isNotEmpty() || state.dealsRaw.isNotEmpty())) item(key = "hero") { HomeHero(state.banners, state.dealsRaw.isNotEmpty(), state.offerProgram, state.catalogOrigin, tightFold, openPage) }
            when {
                state.loading -> item(key = "loading") {
                    Box(Modifier.fillMaxWidth().height(130.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(Modifier.size(26.dp), color = p.red)
                    }
                }
                state.error != null -> item(key = "error") { CatalogError(state.error, onRetry) }
                else -> {
                    item(key = "products-header") {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(zText("জনপ্রিয় পণ্য","Trending Products"), fontSize = if (narrow) 15.5.sp else 16.5.sp, lineHeight = 21.sp, fontWeight = FontWeight.Black, color = p.ink, modifier = Modifier.weight(1f))
                            Row(Modifier.heightIn(min = 48.dp).testTag("home-see-all").clickable(role = Role.Button, onClickLabel = zText("সব পণ্য দেখুন","See all products")) { openPage("all-products", "") }, verticalAlignment = Alignment.CenterVertically) {
                                Text(zText("সব দেখুন","See All"), color = p.red, fontSize = if (narrow) 11.sp else 12.sp, fontWeight = FontWeight.Bold)
                                Spacer(Modifier.width(3.dp))
                                Icon(ZylodIcons.glyph("ArrowRight"), null, tint = p.red, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                    if (state.products.isEmpty()) item(key = "empty") { CatalogError(if (state.offline) "No products to display. Try again." else "No products are available right now.", onRetry) }
                    if(state.products.isNotEmpty())item(key="ranking-note"){
                        Text(zText("ক্যাটালগে নথিভুক্ত মোট বিক্রির ক্রমে","Ordered by total recorded catalog sales"),color=p.muted,fontSize=11.sp)
                    }
                    val first = state.products.take(columns * 4)
                    productGrid(first, columns, state, onToggleWish, openPage, narrow)
                    // Specialist tools stay discoverable without preceding products.
                    item(key = "search-tools") { HomeSearchTools(openPage) }
                    item(key = "services") { HomeQuickAccess(openPage) }
                    productGrid(state.products.drop(first.size), columns, state, onToggleWish, openPage, narrow)
                    if(state.appendFailed)item(key="retry-page"){
                        androidx.compose.material3.OutlinedButton(onClick=onLoadMore,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("home-retry-next-page")){
                            Text(zText("পরের পৃষ্ঠা আবার লোড করুন","Retry the next page"))
                        }
                    }
                    if (state.loadingMore) item(key = "append") {
                        Box(Modifier.fillMaxWidth().padding(10.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(Modifier.size(20.dp), color = p.red, strokeWidth = 2.dp)
                        }
                    }
                }
            }
        }
    }
    }
}

@Composable
private fun DeliveryWholesaleRow(areas: HomeDeliveryDistricts, generation:Int, openPage: (String, String) -> Unit, narrow: Boolean) {
    val p = homePalette()
    var menu by remember { mutableStateOf(false) }
    var sheet by remember { mutableStateOf(false) }
    val location=(areas as? HomeDeliveryDistricts.Known)?.defaultLabel
    if(sheet) key(generation){ DeliveryAreaSheet(areas,{sheet=false},openPage) }
    val visualHeight = if (narrow) 36.dp else 38.dp
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(9.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).heightIn(min = 48.dp).testTag("home-delivery-address")
            .clickable(role = Role.Button, onClickLabel = zText("ডেলিভারি এলাকা বেছে নিন","Choose delivery area")) { sheet = true },
            contentAlignment = Alignment.Center) {
            Surface(shape = RoundedCornerShape(13.dp), color = p.card, shadowElevation = .6.dp, border = BorderStroke(.7.dp, p.border),
                modifier = Modifier.fillMaxWidth().heightIn(min=visualHeight)) {
                Row(Modifier.padding(horizontal = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(ZylodIcons.glyph("Place"), null, tint = p.red, modifier = Modifier.size(if (narrow) 16.dp else 17.dp))
                    Spacer(Modifier.width(6.dp))
                    Column(Modifier.weight(1f)) {
                        Text(zText("ডেলিভারির ঠিকানা","Deliver to"), color = p.ink, fontSize = if (narrow) 9.sp else 10.sp, lineHeight = 11.sp, maxLines = 1)
                        Text(location ?: zText("ঠিকানা বেছে নিন","Choose address"), color = p.ink, fontSize = if (narrow) 10.5.sp else 11.5.sp, lineHeight = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Icon(ZylodIcons.glyph("ExpandMore"), null, tint = p.red, modifier = Modifier.size(16.dp))
                }
            }
        }
        Box(Modifier.width(if (narrow) 116.dp else 124.dp)) {
            Box(Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("home-wholesale-menu")
                .clickable(role = Role.Button, onClickLabel = zText("পাইকারি কেনার বিকল্প","Wholesale buying options")) { menu = true }, contentAlignment = Alignment.Center) {
                Surface(shape = RoundedCornerShape(13.dp), color = p.pink, shadowElevation = .6.dp,
                    border = BorderStroke(.7.dp, p.red.copy(alpha = .11f)), modifier = Modifier.fillMaxWidth().heightIn(min=visualHeight)) {
                    Row(Modifier.padding(horizontal = 7.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Icon(ZylodIcons.glyph("Package"), null, tint = p.red, modifier = Modifier.size(if (narrow) 18.dp else 20.dp))
                        Text(zText("পাইকারি","Wholesale"), fontSize = if (narrow) 10.5.sp else 11.5.sp, lineHeight = 13.sp, fontWeight = FontWeight.Bold, color = p.red, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Icon(ZylodIcons.glyph("ExpandMore"), null, tint = p.red, modifier = Modifier.size(16.dp))
                    }
                }
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                listOf(zText("পাইকারি পণ্য দেখুন","Browse wholesale") to "all-products", zText("বাল্ক অর্ডার","Bulk orders") to "bulk-order", zText("দরপত্রের অনুরোধ","Request a quote") to "rfq-list").forEach { (label, route) ->
                    DropdownMenuItem(text = { Text(label) }, onClick = { menu = false; openPage(route, "") })
                }
            }
        }
    }
}

internal enum class CategoryArtKind { All, Food, Fashion, Electronics, Home, Beauty, Packaging, Other, More }
private data class CategoryTile(val name: String, val kind: CategoryArtKind, val category: CategoryDto? = null)
internal fun categoryKind(category: CategoryDto): CategoryArtKind {
    val key = (category.slug.orEmpty() + " " + category.name).lowercase(Locale.ROOT)
    return when {
        listOf("grocer", "food", "agriculture", "spice").any { it in key } -> CategoryArtKind.Food
        listOf("garment", "fashion", "apparel", "clothing", "textile").any { it in key } -> CategoryArtKind.Fashion
        listOf("electronic", "mobile", "lighting", "computer").any { it in key } -> CategoryArtKind.Electronics
        listOf("home", "kitchen", "furniture", "cookware").any { it in key } -> CategoryArtKind.Home
        listOf("beauty", "care", "cosmetic").any { it in key } -> CategoryArtKind.Beauty
        listOf("packaging", "jute", "carton").any { it in key } -> CategoryArtKind.Packaging
        else -> CategoryArtKind.Other
    }
}
private fun categoryLabel(category: CategoryDto): String = when (category.slug) {
    "agriculture-food" -> "Food & Agro"
    "textiles-fabrics" -> "Fabrics"
    "garments" -> "Fashion"
    "electronics" -> "Electronics"
    "home-garden" -> "Home & Crafts"
    "beauty-personal-care" -> "Beauty & Care"
    "packaging" -> "Packaging"
    "led-lighting" -> "Lighting"
    "leather" -> "Leather"
    else -> category.name
}
private fun primaryCategories(categories: List<CategoryDto>): List<CategoryTile> {
    val selected = mutableListOf<CategoryDto>()
    listOf(CategoryArtKind.Food, CategoryArtKind.Fashion, CategoryArtKind.Electronics, CategoryArtKind.Home, CategoryArtKind.Beauty).forEach { kind ->
        val candidate = if (kind == CategoryArtKind.Fashion)
            categories.firstOrNull { it.slug == "garments" } ?: categories.firstOrNull { categoryKind(it) == kind }
        else categories.firstOrNull { categoryKind(it) == kind }
        if (candidate != null && selected.none { it.id == candidate.id }) selected += candidate
    }
    categories.filter { c -> selected.none { it.id == c.id } }.sortedBy { c -> if (selected.any { categoryKind(it) == categoryKind(c) }) 1 else 0 }.take((5 - selected.size).coerceAtLeast(0)).forEach { selected += it }
    return listOf(CategoryTile("All", CategoryArtKind.All)) + selected.map { CategoryTile(categoryLabel(it), categoryKind(it), it) } + listOf(CategoryTile("More", CategoryArtKind.More))
}

@Composable
private fun HomeCategoryRail(categories: List<CategoryDto>, openPage: (String, String) -> Unit, narrow: Boolean) {
    var sheet by remember { mutableStateOf(false) }
    if(sheet) HomeDepartmentsSheet(categories,{sheet=false},openPage)
    val p = homePalette()
    val lang = LocalZylodLanguage.current
    val tiles = remember(categories,lang) { primaryCategories(categories).map { tile ->
        val bn = when(tile.category?.slug) {
            "agriculture-food" -> "মুদিপণ্য"; "textiles-fabrics" -> "কাপড়"; "garments" -> "পোশাক"; "electronics" -> "ইলেকট্রনিক্স"
            "home-garden" -> "ঘর ও বাগান"; "beauty-personal-care" -> "সৌন্দর্য"; "packaging" -> "মোড়ক"; "led-lighting" -> "আলোকসজ্জা"; "leather" -> "চামড়া"
            else -> when(tile.kind) { CategoryArtKind.All -> "সকল"; CategoryArtKind.More -> "আরও"; else -> tile.category?.name ?: tile.name }
        }
        tile.copy(name=lang.choose(bn,tile.name))
    } }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val gap = 4.dp
        val width = ((maxWidth - gap * (tiles.size - 1)) / tiles.size).coerceIn(48.dp, 100.dp)
        val railWidth = maxWidth
        val measurer = rememberTextMeasurer()
        val density = LocalDensity.current
        LazyRow(modifier=Modifier.testTag("home-category-rail"), horizontalArrangement = Arrangement.spacedBy(gap), contentPadding = PaddingValues(vertical = 2.dp)) {
            items(tiles, key = { it.category?.id ?: it.name }) { tile ->
                val active = tile.kind == CategoryArtKind.All
                // Scroll wider tiles rather than neutralizing the system font scale.
                val weight = if (active) FontWeight.Bold else FontWeight.Medium
                val textStyle=LocalTextStyle.current.copy(fontSize=10.sp,lineHeight=14.sp,letterSpacing=0.sp,fontWeight=weight)
                // Measure the full localized label with the same effective font style as
                // the displayed Text, including Bangla conjuncts, spaces and glyph bearings.
                val required=with(density){measurer.measure(AnnotatedString(tile.name),style=textStyle,softWrap=false,maxLines=1).size.width.toDp()}+8.dp
                val tileWidth = maxOf(width,required).coerceAtMost(railWidth)
                Surface(shape = RoundedCornerShape(13.dp), color = if (active) p.pink else p.card,
                    shadowElevation = 1.dp, border = BorderStroke(.7.dp, if (active) p.red.copy(alpha = .10f) else p.border),
                    modifier = Modifier.width(tileWidth).heightIn(min = if (narrow) 57.dp else 62.dp).testTag("home-category-" + (tile.category?.id ?: tile.kind.name.lowercase())).clickable(role = Role.Button, onClickLabel = tile.category?.name ?: tile.name) {
                        when (tile.kind) {
                            CategoryArtKind.All -> openPage("category-browser", "")
                            CategoryArtKind.More -> sheet = true
                            else -> tile.category?.let { openPage("category-products", it.slug?.takeIf(String::isNotBlank)?.let{v->"category="+Uri.encode(v)}?:"categoryId="+Uri.encode(it.id)) }
                        }
                    }) {
                    Column(Modifier.padding(horizontal = 2.dp, vertical = if (narrow) 4.dp else 5.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                        CategoryArtwork(tile.kind, Modifier.size(if (narrow) 26.dp else 29.dp))
                        Spacer(Modifier.height(if (narrow) 3.dp else 4.dp))
                        CategoryRailLabel(tile.name,"home-category-title-"+(tile.category?.id ?: tile.kind.name.lowercase()), if (active) p.red else p.ink,
                            if (active) FontWeight.Bold else FontWeight.Medium)
                    }
                }
            }
        }
    }
}

/** Fit real category words using the device's actual font metrics. No mid-word
 * line split (the previous real compact/tall captures broke Electronics and
 * Packaging). Multi-word names keep their deliberate two-line hierarchy. */
@Composable
private fun CategoryRailLabel(name: String, tag:String, color: Color, weight: FontWeight) {
    Box(Modifier.fillMaxWidth().heightIn(min = 22.dp), contentAlignment = Alignment.Center) {
        Text(name, modifier=Modifier.fillMaxWidth().testTag(tag), color=color, fontSize=10.sp, lineHeight=14.sp, letterSpacing=0.sp,
            fontWeight=weight, softWrap=true, overflow=TextOverflow.Clip, textAlign=TextAlign.Center)
    }
}

private data class HeroSlide(val key: String, val title: String, val subtitle: String?, val image: String?, val pageId: String?, val query: String, val deals: Boolean = false)
@Composable
private fun HomeHero(banners: List<BannerDto>, hasDeals: Boolean, program:HomeOffersAvailability,catalogOrigin: String?, tightFold:Boolean, openPage: (String, String) -> Unit) {
    val p = homePalette()
    val slides = remember(banners, hasDeals) {
        buildList {
            if (hasDeals) add(HeroSlide("deals", "Wholesale Deals\nfor Your Business", "Browse available offers from wholesale suppliers.", null, "flash-deals", "", deals = true))
            addAll(banners.map { HeroSlide(it.id, it.title, it.subtitle, it.imageUrl, it.linkPageId, it.linkParams.orEmpty()) })
        }
    }
    if (slides.isEmpty()) return
    val pager = rememberPagerState(pageCount = { slides.size })
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        // On a short phone leave room for the actual price and MOQ, not a larger promotion.
        val height = if(tightFold) 95.dp else (maxWidth / 2.82f).coerceIn(112.dp, 185.dp)
        val compact = maxWidth < 350.dp
        Box(Modifier.fillMaxWidth().height(height).clip(RoundedCornerShape(15.dp)).background(p.hero)) {
            HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { index ->
                val slide = slides.getOrNull(index) ?: return@HorizontalPager
                HeroSlideCard(slide, compact, tightFold, program,catalogOrigin, openPage)
            }
            if (slides.size > 1) Row(Modifier.align(Alignment.BottomCenter).padding(bottom = 7.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                repeat(slides.size) { index ->
                    Box(Modifier.size(if (index == pager.currentPage) 7.dp else 6.dp).clip(CircleShape)
                        .background(if (index == pager.currentPage) p.red else p.red.copy(alpha = .20f)))
                }
            }
        }
    }
}
@Composable
private fun HeroSlideCard(slide: HeroSlide, compact: Boolean, tightFold:Boolean, program:HomeOffersAvailability, catalogOrigin: String?, openPage: (String, String) -> Unit) {
    val p = homePalette()
    val context = LocalContext.current
    val url = remember(catalogOrigin, slide.image) { resolveHomeImage(slide.image, catalogOrigin) }
    val target=remember(slide.pageId,slide.query,program){homeBannerPlan(slide.pageId,slide.query,program)}
    var reviewing by remember(slide.key,target){mutableStateOf(false)}
    if(reviewing && target!=null)HomeBannerDestination(slide.title,target,{reviewing=false},{reviewing=false;openPage(target.page,target.query)})
    // The real linked banner is the full accessible touch target; the
    // reference's small visual Shop Now capsule does not shrink the hit area.
    val dealsHeadline = zText("পাইকারি অফার","Wholesale Deals for Your Business")
    val banner = if (target != null) Modifier.fillMaxSize().testTag("home-hero-" + slide.key).clickable(role = Role.Button,
        onClickLabel = zText("ব্যানারের গন্তব্য দেখুন","Review banner destination")) { reviewing=true } else Modifier.fillMaxSize()
    Box(banner) {
        Box(Modifier.align(Alignment.CenterEnd).fillMaxHeight().fillMaxWidth(.49f)) {
            if (slide.deals) Image(painterResource(R.drawable.home_wholesale_warehouse), null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            else if (url != null) AsyncImage(model = remember(url) { ImageRequest.Builder(context).data(url).crossfade(true).build() },
                contentDescription = null, placeholder = ColorPainter(p.hero), error = ColorPainter(p.hero), contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            Box(Modifier.fillMaxHeight().fillMaxWidth(.45f).background(Brush.horizontalGradient(listOf(p.hero, Color.Transparent))))
        }
        Column(Modifier.align(Alignment.CenterStart).fillMaxWidth(.63f).padding(start = 16.dp, end = 5.dp, top = 6.dp, bottom = 9.dp), verticalArrangement = Arrangement.Center) {
            Text(buildAnnotatedString {
                if (slide.deals) { append(dealsHeadline) }
                else {
                    val emphasis = slide.title.indexOf("for your business", ignoreCase = true)
                    if (emphasis >= 0) {
                        append(slide.title.substring(0, emphasis).trimEnd())
                        append('\n')
                        withStyle(SpanStyle(color = p.red)) { append(slide.title.substring(emphasis)) }
                    } else append(slide.title)
                }
            }, color = p.ink, fontSize = if (compact) 16.5.sp else 18.sp, lineHeight = if (compact) 18.5.sp else 20.sp,
                letterSpacing = 0.sp, fontWeight = FontWeight.Black, maxLines = if(tightFold)2 else 3, overflow = TextOverflow.Ellipsis)
            slide.subtitle?.takeIf(String::isNotBlank)?.let { Text(if(slide.deals) zText("পাইকারি সরবরাহকারীদের বর্তমান অফার দেখুন।",it) else it, color = p.ink, fontSize = if (compact) 10.sp else 11.sp, lineHeight = if (compact) 12.sp else 13.sp,
                letterSpacing = 0.sp, maxLines = if(tightFold)1 else 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp)) }
            if (target != null) {
                Row(Modifier.padding(top = 5.dp).clip(RoundedCornerShape(50)).background(p.red)
                    .padding(horizontal = 12.dp, vertical = 5.dp), horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(zText("এখনই দেখুন","Shop Now"), color = Color.White, fontSize = 12.sp, lineHeight = 14.sp, fontWeight = FontWeight.Bold)
                    Icon(ZylodIcons.glyph("ArrowRight"), null, tint = Color.White, modifier = Modifier.size(14.dp))
                }
            }
        }
    }
}

private fun LazyListScope.productGrid(products: List<ProductDto>, columns: Int, state: HomeUiState, onToggleWish: (String) -> Unit, openPage: (String, String) -> Unit, narrow: Boolean) {
    products.chunked(columns).forEach { row ->
        item(key = "product-row-" + row.first().id, contentType = "product-row") {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                row.forEach { product ->
                    FeaturedCard(product, state.catalogOrigin, product.id in state.wishedIds, product.id in state.savingIds, { onToggleWish(product.id) }, openPage, Modifier.weight(1f), narrow)
                }
                repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

@Composable
private fun FeaturedCard(product: ProductDto, catalogOrigin: String?, wished: Boolean, saving: Boolean, onToggleWish: () -> Unit, openPage: (String, String) -> Unit, modifier: Modifier = Modifier, narrow: Boolean = false) {
    val p = homePalette()
    val largeType=LocalDensity.current.fontScale>=1.45f
    val context = LocalContext.current
    val url = remember(catalogOrigin, product.firstImage) { resolveHomeImage(product.firstImage, catalogOrigin) }
    val open = { openPage("product-detail", "productId=" + Uri.encode(product.id)) }
    val offer = remember(product) { homeOffer(product) }
    val language = LocalZylodLanguage.current
    val display = remember(offer,language) { homeCommercialText(offer,language) }
    Surface(shape = RoundedCornerShape(12.dp), color = p.card, shadowElevation = .6.dp, border = BorderStroke(.6.dp, p.border),
        modifier = modifier.testTag("home-product-" + product.id).clickable(role = Role.Button, onClickLabel = zText("পণ্য দেখুন: ","View ") + product.name, onClick = open)) {
        Box {
            Column(Modifier.padding(4.dp)) {
                Box(Modifier.fillMaxWidth().aspectRatio(2.10f).clip(RoundedCornerShape(9.dp)).background(p.photo)
                    .testTag("home-preview-"+product.id).clickable(role=Role.Button,onClickLabel=zText("দ্রুত প্রিভিউ: ","Quick preview: ")+product.name) {
                        openPage("product-quick-view","productId="+Uri.encode(product.id))
                    }, contentAlignment = Alignment.Center) {
                    if (url != null) AsyncImage(model = remember(url) { ImageRequest.Builder(context).data(url).crossfade(true).build() },
                        contentDescription = product.name, placeholder = ColorPainter(p.photo), error = ColorPainter(p.photo), contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
                    else Icon(ZylodIcons.glyph("Package"), zText("পণ্যের ছবি নেই","No product image"), tint = p.muted.copy(alpha = .6f), modifier = Modifier.size(35.dp))
                    Box(Modifier.align(Alignment.TopEnd).size(48.dp).testTag("home-wish-" + product.id)
                        .clickable(enabled = !saving, role = Role.Button, onClickLabel = (if (wished) zText("পছন্দের তালিকা থেকে সরান: ","Remove from wishlist: ") else zText("পছন্দের তালিকায় রাখুন: ","Save to wishlist: ")) + product.name, onClick = onToggleWish),
                        contentAlignment = Alignment.Center) {
                        Box(Modifier.size(if (narrow) 21.dp else 23.dp).clip(CircleShape).background(p.card.copy(alpha = .90f)),
                            contentAlignment = Alignment.Center) {
                            if (saving) CircularProgressIndicator(Modifier.size(15.dp), color = p.red, strokeWidth = 2.dp)
                            else Icon(ZylodIcons.glyph("FavoriteBorder", filled = wished), if (wished) zText("সংরক্ষিত","Saved") else zText("পছন্দের তালিকা","Wishlist"),
                                tint = if (wished) p.red else p.ink, modifier = Modifier.size(if (narrow) 14.dp else 15.dp))
                        }
                    }
                }
                Column(Modifier.padding(start = 3.dp, end = 3.dp, top = 3.dp, bottom = 2.dp)) {
                    Text(product.name, fontSize = if (narrow) 11.sp else 11.5.sp, lineHeight = if (narrow) 13.sp else 14.sp, fontWeight = FontWeight.Bold, color = p.ink, minLines = 1, maxLines = if(largeType)Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis)
                    val details = listOfNotNull(display.contents, product.category?.name?.takeIf(String::isNotBlank), product.supplier?.companyName?.takeIf(String::isNotBlank)).distinct().joinToString(" · ")
                    Text(details, fontSize = if (narrow) 8.sp else 8.5.sp, lineHeight = 11.sp, color = p.muted, maxLines = if(largeType)Int.MAX_VALUE else 1, overflow = TextOverflow.Ellipsis, modifier=Modifier.testTag("home-contents-"+product.id))
                    Column(Modifier.fillMaxWidth().padding(top = 2.dp, end = if(largeType)0.dp else 48.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(buildAnnotatedString {
                            append(display.price)
                            display.each?.let { unit -> withStyle(SpanStyle(fontSize = 10.sp, fontWeight = FontWeight.SemiBold)) { append(" / "); append(unit) } }
                        }, fontSize = if (narrow) 13.5.sp else 14.5.sp, lineHeight = 16.sp, letterSpacing = 0.sp, color = p.red, fontWeight = FontWeight.Black,
                            modifier = Modifier.fillMaxWidth().testTag("home-price-" + product.id))
                        if(display.minimum!=null) Box(Modifier.clip(RoundedCornerShape(12.dp)).background(p.pink).padding(horizontal=5.dp,vertical=2.dp)){
                            Text(display.minimum,fontSize=8.5.sp,lineHeight=13.sp,letterSpacing=0.sp,fontWeight=FontWeight.SemiBold,color=p.ink,
                                modifier=Modifier.fillMaxWidth().testTag("home-moq-"+product.id))
                        }
                    }
                }
                if(largeType)Spacer(Modifier.height(48.dp))
            }
            // Reference-sized visible control, a distinct full 44dp target.
            // Its overlay on the full card preserves dense real price/MOQ.
            Box(Modifier.align(Alignment.BottomEnd).padding(end = 3.dp, bottom = 2.dp).size(48.dp).testTag("home-buy-" + product.id)
                .clickable(role = Role.Button, onClickLabel = zText("কেনার বিকল্প দেখুন: ","Choose buying options for ") + product.name, onClick = open), contentAlignment = Alignment.Center) {
                Box(Modifier.size(if (narrow) 26.dp else 28.dp).clip(RoundedCornerShape(8.dp)).background(p.red),
                    contentAlignment = Alignment.Center) {
                    Icon(ZylodIcons.glyph("ShoppingCart"), zText("কেনার বিকল্প","Buying options"), tint = Color.White, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}

@Composable
private fun CatalogError(message: String, onRetry: () -> Unit) {
    val p = homePalette()
    Surface(shape = RoundedCornerShape(15.dp), color = p.card, border = BorderStroke(1.dp, p.border), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Icon(ZylodIcons.glyph("CloudOff"), null, tint = p.muted, modifier = Modifier.size(30.dp))
            Text(message, color = p.ink, fontSize = 13.sp, textAlign = TextAlign.Center)
            Text(zText("আবার চেষ্টা করুন","Retry"), color = p.red, fontWeight = FontWeight.Bold, fontSize = 13.sp,
                modifier = Modifier.clickable(role = Role.Button, onClick = onRetry).padding(12.dp))
        }
    }
}

internal fun resolveUrl(raw: String?): String? = resolveHomeImage(raw,
    com.zylod.wholesale.data.api.ServerConfig.cached(com.zylod.wholesale.ZylodApp.instance))
