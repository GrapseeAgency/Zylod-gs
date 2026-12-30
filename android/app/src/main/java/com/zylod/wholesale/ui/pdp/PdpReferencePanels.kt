package com.zylod.wholesale.ui.pdp

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.zylod.wholesale.data.api.ProductDetailDto
import com.zylod.wholesale.data.api.ProductVariantDto
import com.zylod.wholesale.data.api.exactQuantityText
import com.zylod.wholesale.data.api.purchaseIssue
import com.zylod.wholesale.data.api.recordedSku
import com.zylod.wholesale.data.api.wholesaleOrderUnit
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

internal enum class PdpReferencePanel { Images, Variants, Supplier }

@Composable
internal fun pdpUnit(unit: String): String = zText(
    when(unit.lowercase()) {
        "bundle", "pack" -> "প্যাক"
        "pcs", "piece" -> "পিস"
        "kg" -> "কেজি"
        "g" -> "গ্রাম"
        "box" -> "বক্স"
        "dozen" -> "ডজন"
        "liter", "litre", "l" -> "লিটার"
        "meter", "metre", "m" -> "মিটার"
        else -> unit
    }, unit,
)

@Composable
internal fun PdpPanelFrame(
    tag: String, heading: String, action: String, onBack: () -> Unit,
    onAction: () -> Unit = onBack, enabled: Boolean = true, headerTitle: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    BackHandler(onBack = onBack)
    Scaffold(
        modifier = Modifier.fillMaxSize().testTag(tag),
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            Column {
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 6.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onBack, modifier = Modifier.size(48.dp).testTag("pdp-panel-back")) {
                        Icon(Icons.AutoMirrored.Outlined.ArrowBack, zText("ফিরে যান", "Go back"))
                    }
                    Text(headerTitle ?: zText("পণ্যের বিস্তারিত", "Product details"),
                        modifier = Modifier.weight(1f).padding(vertical = 8.dp),
                        fontSize = 18.sp, fontWeight = FontWeight.Bold)
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        },
        bottomBar = {
            Column(Modifier.background(MaterialTheme.colorScheme.surfaceContainer)) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Button(onClick = onAction, enabled = enabled, shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp)
                        .fillMaxWidth().heightIn(min = 48.dp).testTag("pdp-panel-confirm")) {
                    Text(action, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                }
            }
        },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).testTag("pdp-panel-scroll")
            .verticalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(heading, fontSize = 22.sp, fontWeight = FontWeight.Black)
            content()
        }
    }
}

@Composable
internal fun PdpPanelCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(horizontal = 12.dp), content = content)
    }
}

@Composable
internal fun PdpPanelRow(
    label: String, value: String, tag: String, onClick: (() -> Unit)? = null,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(tag)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(label, modifier = Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
        Text(value, modifier = Modifier.weight(1f).testTag(tag+"-value"), textAlign = TextAlign.End, fontSize = 14.sp,
            fontWeight = FontWeight.Bold, color = if (onClick != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
    }
}

@Composable
internal fun PdpImagePanel(product: ProductDetailDto, server: String, startingIndex: Int, onBack: () -> Unit) {
    val images = product.galleryImages
    val locale = LocalZylodLanguage.current
    var index by rememberSaveable(product.id) { mutableIntStateOf(startingIndex.coerceIn(0, maxOf(0, images.lastIndex))) }
    val current = index.coerceIn(0, maxOf(0, images.lastIndex))
    PdpPanelFrame("design-021-01-image-preview", zText("পণ্যের ছবি বড় করে", "Enlarge product image"),
        zText("ফিরে যান", "Go back"), onBack) {
        if (images.isEmpty()) {
            Text(zText("এই পণ্যের কোনো ছবি দেওয়া হয়নি।", "No image has been supplied for this product."),
                modifier = Modifier.testTag("pdp-no-images"), color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            key(current, images[current]) {
                ZoomableProductImage(productMediaUrl(images[current], server), product.name)
            }
            if (images.size > 1) LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                itemsIndexed(images) { i, raw ->
                    val picked = current == i
                    Surface(shape = RoundedCornerShape(10.dp), border = BorderStroke(1.dp,
                        if (picked) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.size(56.dp).testTag("pdp-media-thumb-$i")
                            .selectable(selected = picked, role = Role.RadioButton, onClick = { index = i })) {
                        AsyncImage(model = productMediaUrl(raw, server), contentDescription =
                            zText("ছবি ", "Image ") + locale.digits((i+1).toString()),
                            contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize().padding(4.dp))
                    }
                }
            }
        }
        PdpPanelCard {
            PdpPanelRow(zText("পণ্য", "Product"), product.name, "pdp-media-product")
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            PdpPanelRow(zText("ছবি", "Image"),
                if (images.isNotEmpty()) locale.digits((current+1).toString()+"/"+images.size)
                else zText("তথ্য নেই", "Unavailable"), "pdp-media-index")
        }
    }
}

@Composable
internal fun ZoomableProductImage(url: String?, name: String) {
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }
    var size by remember { mutableStateOf(IntSize.Zero) }
    var failed by remember(url) { mutableStateOf(url == null) }
    var loaded by remember(url) { mutableStateOf(false) }
    var retry by remember { mutableIntStateOf(0) }
    fun applyZoom(next: Float, pan: Offset = Offset.Zero) {
        scale = next.coerceIn(1f, 4f)
        val x = size.width*(scale-1f)/2f
        val y = size.height*(scale-1f)/2f
        offset = Offset((offset.x+pan.x).coerceIn(-x,x), (offset.y+pan.y).coerceIn(-y,y))
    }
    val transform = rememberTransformableState { zoom, pan, _ -> applyZoom(scale*zoom,pan) }
    Box(Modifier.fillMaxWidth().aspectRatio(2.16f).clip(RoundedCornerShape(12.dp))
        .background(MaterialTheme.colorScheme.surfaceContainer).clipToBounds().onSizeChanged { size=it }
        .transformable(transform).testTag("pdp-zoom-image"), contentAlignment = Alignment.Center) {
        if (!failed && url != null) {
            key(retry) {
                AsyncImage(model = ImageRequest.Builder(LocalContext.current).data(url).build(),
                    contentDescription = name, contentScale = ContentScale.Fit,
                    onSuccess = { loaded = true }, onError = { failed = true; loaded = false },
                    modifier = Modifier.fillMaxSize().then(if(loaded)Modifier.testTag("pdp-zoom-loaded") else Modifier).graphicsLayer {
                        scaleX=scale;scaleY=scale;translationX=offset.x;translationY=offset.y
                    })
            }
        } else Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(8.dp)) {
            Text(zText("ছবি লোড করা যায়নি", "Image could not be loaded"), textAlign = TextAlign.Center)
            if (url != null) TextButton(onClick = { failed=false; retry++ }, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(zText("আবার চেষ্টা করুন", "Retry"))
            }
        }
    }
    if (!failed) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = { applyZoom(scale-0.5f) }, enabled = scale>1f,
            modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("pdp-zoom-out")) { Text("−") }
        OutlinedButton(onClick = { applyZoom(1f) }, modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
            Text(LocalZylodLanguage.current.digits((scale*100).toInt().toString())+"%")
        }
        OutlinedButton(onClick = { applyZoom(scale+0.5f) }, enabled = scale<4f,
            modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("pdp-zoom-in")) { Text("+") }
    }
}

@Composable
internal fun PdpVariantPanel(
    product: ProductDetailDto, selectedId: String?, quantity: Double?, current: Boolean,
    onConfirm: (String?) -> Unit, onBack: () -> Unit,
) {
    var draft by rememberSaveable(product.id) { mutableStateOf(selectedId) }
    val lang = LocalZylodLanguage.current
    val unit = pdpUnit(wholesaleOrderUnit(product.unit, product.bundleSize))
    fun eligible(row: ProductVariantDto) = current && product.purchaseIssue(exactQuantityText(product.moq), row.id)==null
    val chosen = product.variants.firstOrNull { it.id == draft }
    PdpPanelFrame("design-021-02-variant-review", zText("ভ্যারিয়েন্ট ও ইউনিট", "Variant and unit"),
        zText("নির্বাচন করুন", "Confirm selection"), onBack, onAction = { onConfirm(chosen?.id) },
        enabled = current && (product.variants.isEmpty() || (chosen != null && eligible(chosen)))) {
        if (product.variants.isEmpty()) Text(zText("এই পণ্যের আলাদা ভ্যারিয়েন্ট নেই।", "This product has no separate options."))
        // Server variants are exact, individually purchasable IDs, not
        // independently combinable color/size values invented by this UI.
        product.variants.forEach { row ->
            val active = draft == row.id
            val available = eligible(row)
            Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surfaceContainer,
                border = BorderStroke(1.dp, if (active) MaterialTheme.colorScheme.primary.copy(alpha=.5f)
                    else MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth().heightIn(min=56.dp).testTag("pdp-review-option-"+row.id)
                    .selectable(selected=active, enabled=available, role=Role.RadioButton, onClick={draft=row.id})) {
                Row(Modifier.padding(horizontal=12.dp, vertical=10.dp), verticalAlignment=Alignment.CenterVertically) {
                    RadioButton(selected=active, enabled=available,onClick=null)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(listOfNotNull(row.variantName,row.variantValue).joinToString(": ").ifBlank {
                            zText("ভ্যারিয়েন্টের তথ্য নেই", "Option details unavailable") }, fontSize=14.sp,fontWeight=FontWeight.Bold)
                        recordedSku(row.skuWire)?.let { Text("SKU "+it, fontSize=12.sp) }
                        if(!available) Text(zText("বর্তমানে কেনার উপযোগী নয়", "Not currently purchasable"),
                            fontSize=12.sp,color=MaterialTheme.colorScheme.error)
                    }
                }
            }
        }
        PdpPanelCard {
            PdpPanelRow(zText("পরিমাণ", "Quantity"), quantity?.let { lang.digits(exactQuantityText(it))+" "+unit }
                ?: zText("পরিমাণ যাচাই করুন", "Check quantity"), "pdp-review-quantity")
            HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
            PdpPanelRow(zText("ন্যূনতম অর্ডার", "Minimum order"),
                lang.digits(exactQuantityText(product.moq))+" "+unit, "pdp-review-moq")
        }
        if(!current) Text(zText("বর্তমান পণ্যের তথ্য যাচাই করা যায়নি।", "Current listing could not be verified."),
            color=MaterialTheme.colorScheme.error)
    }
}

@Composable
internal fun PdpSupplierPanel(product: ProductDetailDto, current: Boolean, onBack: () -> Unit, onStore: ()->Unit, onChat: ()->Unit) {
    val supplier = product.supplier
    PdpPanelFrame("design-021-03-supplier", zText("সরবরাহকারীর পরিচয়", "Supplier identity"),
        zText("ফিরে যান", "Go back"),onBack) {
        if(supplier==null) {
            Text(zText("সরবরাহকারীর তথ্য পাওয়া যায়নি।", "Supplier information is unavailable."))
        } else PdpPanelCard {
            PdpPanelRow(zText("দোকান","Store"), supplier.companyName?.takeIf{it.isNotBlank()}
                ?:zText("তথ্য নেই","Unavailable"), "pdp-supplier-store",
                onClick=if(current && supplier.id.isNotBlank()) onStore else null)
            HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
            PdpPanelRow(zText("যাচাই","Verification"), when(supplier.verificationStatus) {
                "approved" -> zText("যাচাইকৃত","Verified")
                null -> zText("তথ্য নেই","Unavailable")
                else -> zText("যাচাই নিশ্চিত নয়","Verification not confirmed")
            }, "pdp-supplier-verification")
            HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant)
            PdpPanelRow(zText("যোগাযোগ","Contact"),
                if(current && !supplier.userId.isNullOrBlank()) zText("চ্যাট","Chat")
                else zText("যোগাযোগের তথ্য নেই","Contact unavailable"), "pdp-supplier-chat",
                onClick=if(current && !supplier.userId.isNullOrBlank()) onChat else null)
        }
    }
}
