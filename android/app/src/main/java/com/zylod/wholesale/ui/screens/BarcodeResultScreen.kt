package com.zylod.wholesale.ui.screens

import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.BarcodeCatalogApi
import com.zylod.wholesale.data.api.BarcodeCatalogMatch
import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.data.api.ServerConfig
import com.zylod.wholesale.data.api.exactMatch
import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.wholesaleBundleLabel
import com.zylod.wholesale.ui.finance.RouteQueryHelper
import com.zylod.wholesale.ui.home.resolveUrl
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import com.zylod.wholesale.ui.wallet.formatBdt
import kotlinx.coroutines.CancellationException

data object BarcodeResultPageMeta : NativePageMeta() {
    override val pageId = "barcode-result"
    override val title = "Scan Result"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = "api/search/barcode"
    override val summary = "The current, exact catalog result for a scanned or manually entered code."
    override val tabHint = "home"
    override val bullets = listOf("Real product identity, selected variant and canonical minimum-order terms when available.")
    override val related = listOf(NativePageLink("barcode-scanner", "Scan again"), NativePageLink("search-home", "Search products"))
}

private sealed interface ScanLookupState {
    data object Loading : ScanLookupState
    data class Found(val product: ProductDto, val matched: BarcodeCatalogMatch) : ScanLookupState
    data class NoMatch(val ambiguous: Boolean, val message: String) : ScanLookupState
    data class Failed(val message: String) : ScanLookupState
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BarcodeResultScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    val context = LocalContext.current
    val code = remember(query) { RouteQueryHelper.queryParam(query, "code").trim() }
    var retry by remember { mutableIntStateOf(0) }
    var state by remember(code) { mutableStateOf<ScanLookupState>(ScanLookupState.Loading) }
    LaunchedEffect(code, retry) {
        if (code.length !in 1..300 || code.any { it.isISOControl() }) {
            state = ScanLookupState.NoMatch(false, "Enter a valid code or scan another product.")
            return@LaunchedEffect
        }
        state = ScanLookupState.Loading
        try {
            val base = ServerConfig.resolve(context.applicationContext)
            val response = ApiClient.retrofit(base).create(BarcodeCatalogApi::class.java).lookup(code)
            val body = response.body()
            val exact = body?.exactMatch()
            state = when {
                response.isSuccessful && exact != null -> ScanLookupState.Found(exact.first, exact.second)
                response.isSuccessful && body?.success == true && body.state == "ambiguous" && body.data == null ->
                    ScanLookupState.NoMatch(true, body.message ?: "More than one product matches this exact code.")
                response.isSuccessful && body?.success == true && body.state == "not_found" && body.data == null ->
                    ScanLookupState.NoMatch(false, "No listed product or variant matches this exact code.")
                response.isSuccessful && body?.success == true ->
                    ScanLookupState.Failed("The server did not verify an exact catalog match. Search manually or retry.")
                else -> ScanLookupState.Failed("Catalog lookup is unavailable. Check your connection and try again.")
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (_: Exception) {
            state = ScanLookupState.Failed("Could not reach the catalog. Check your connection and try again.")
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Scan result", fontWeight = FontWeight.Bold, fontSize = 19.sp) },
                navigationIcon = {
                    if (onBack != null) IconButton(onClick = onBack) {
                        Icon(ZylodIcons.glyph("ArrowBack"), "Go back")
                    }
                },
                actions = { TextButton(onClick = { openPage("barcode-scanner", "") }) { Text("Scan again") } },
            )
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState())
            .padding(16.dp).testTag("native-barcode-result"),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceVariant,
                modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(ZylodIcons.glyph("Scan"), null, Modifier.size(22.dp), tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.width(8.dp))
                    Column {
                        Text("Product code", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(code.ifBlank { "No code entered" }, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            when (val current = state) {
                ScanLookupState.Loading -> Box(Modifier.fillMaxWidth().height(180.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
                is ScanLookupState.Found -> ExactBarcodeCard(current.product, current.matched, openPage)
                is ScanLookupState.NoMatch -> {
                    ScanFeedback(
                        if (current.ambiguous) "More than one exact match" else "No exact match found",
                        current.message,
                        if (current.ambiguous) "barcode-ambiguous" else "barcode-not-found",
                    )
                }
                is ScanLookupState.Failed -> {
                    ScanFeedback("Could not verify this code", current.message, "barcode-retry-state")
                    OutlinedButton(onClick = { retry++ }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                        Icon(ZylodIcons.glyph("Refresh"), null, Modifier.size(19.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Retry exact lookup")
                    }
                }
            }
            OutlinedButton(onClick = { openPage("search-home", "") }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                shape = RoundedCornerShape(13.dp)) { Text("Search the catalog manually") }
        }
    }
}

@Composable
private fun ScanFeedback(title: String, message: String, testTag: String) {
    Surface(shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth().testTag(testTag)) {
        Column(Modifier.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Icon(ZylodIcons.glyph("Search"), null, Modifier.size(44.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(title, fontSize = 18.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Text(message, fontSize = 13.sp, lineHeight = 19.sp, textAlign = TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun ExactBarcodeCard(product: ProductDto, matched: BarcodeCatalogMatch, openPage: (String, String) -> Unit) {
    val image = remember(product.firstImage) { resolveUrl(product.firstImage) }
    val orderUnit = matched.orderUnit ?: "unit"
    val terms = matched.terms
    val verifiedPrice = terms?.let { current ->
        current.unitPrice?.takeIf { current.issue == null && current.quantity == product.moq &&
            it.isFinite() && it > 0 && product.currency == "BDT" }
    }
    Surface(shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth().testTag("barcode-exact-product")) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(ZylodIcons.glyph("CheckCircle"), null, Modifier.size(19.dp), tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(6.dp))
                Text("Exact catalog match", color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }
            Box(Modifier.fillMaxWidth().aspectRatio(1.85f).clip(RoundedCornerShape(13.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
                if (image != null) AsyncImage(model = image, contentDescription = product.name,
                    modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                else Icon(ZylodIcons.glyph("Package"), "No product photo", Modifier.size(48.dp))
            }
            Text(product.name, fontSize = 20.sp, fontWeight = FontWeight.Bold)
            product.supplier?.companyName?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp) }
            if (matched.variantId != null) {
                val variant = listOfNotNull(matched.variantName, matched.variantValue).joinToString(": ")
                Text("Matched variant: " + variant.ifBlank { matched.variantSku.orEmpty() }, fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold, modifier = Modifier.testTag("barcode-matched-variant"))
            }
            wholesaleBundleLabel(product.unit, product.bundleSize)?.let { Text(it, fontSize = 13.sp) }
            Text("MOQ: " + exactQuantityText(product.moq) + " " + orderUnit, fontSize = 13.sp)
            matched.availableStock?.takeIf { it.isFinite() && it >= 0 }?.let {
                Text("Current stock: " + exactQuantityText(it) + " " + orderUnit, fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (verifiedPrice != null) {
                Text(formatBdt(verifiedPrice) + " / " + orderUnit, fontSize = 22.sp,
                    color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold,
                    modifier = Modifier.testTag("barcode-moq-price"))
                Text("Price at minimum order. Final cart terms are checked again.", fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                val issue = when (terms?.issue) {
                    "variant_required" -> "Choose a variant to see its exact buying terms."
                    "insufficient_stock" -> "Not enough stock for the minimum order."
                    "above_current_maximum" -> "The current order limit is below the minimum."
                    else -> "View the product for current buying terms."
                }
                Text(issue, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
            }
            Button(
                onClick = {
                    val params = "productId=" + Uri.encode(product.id) +
                        (matched.variantId?.let { "&variantId=" + Uri.encode(it) } ?: "")
                    openPage("product-detail", params)
                },
                shape = RoundedCornerShape(13.dp),
                modifier = Modifier.fillMaxWidth().heightIn(min = 50.dp).testTag("barcode-view-product"),
            ) { Text("View buying options", fontWeight = FontWeight.SemiBold) }
        }
    }
}
