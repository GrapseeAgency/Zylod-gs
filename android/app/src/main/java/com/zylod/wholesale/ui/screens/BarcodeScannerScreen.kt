package com.zylod.wholesale.ui.screens

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.zylod.wholesale.ui.BarcodeScannerActivity
import com.zylod.wholesale.ui.icons.Icon
import com.zylod.wholesale.ui.icons.ZylodIcons
import com.zylod.wholesale.ui.pages.NativePageKind
import com.zylod.wholesale.ui.pages.NativePageLink
import com.zylod.wholesale.ui.pages.NativePageMeta
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Native barcode/QR entry, using the actual CameraX scanner and a local
 * ML Kit photo decode. Only the decoded code is sent to the public catalog,
 * not the customer's photograph. No link is launched outside Zylod. */
data object BarcodeScannerPageMeta : NativePageMeta() {
    override val pageId = "barcode-scanner"
    override val title = "Barcode Scanner"
    override val category = "Search & Navigation"
    override val kind = NativePageKind.CONTENT
    override val endpoint: String? = "api/search/barcode"
    override val summary = "Scan a product barcode or QR code, choose a photo, or enter the exact SKU."
    override val tabHint = "home"
    override val bullets = listOf("Real camera and local photo decoding.", "Exact public catalog match; no arbitrary substitution.")
    override val related = listOf(NativePageLink("search-home", "Search products"))
}

@Composable
fun BarcodeScannerScreen(onBack: (() -> Unit)?, openPage: (String, String) -> Unit, query: String) {
    SharedBarcodeScannerScreen("Barcode & QR scanner", onBack, openPage)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SharedBarcodeScannerScreen(
    title: String,
    onBack: (() -> Unit)?,
    openPage: (String, String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    var manual by rememberSaveable { mutableStateOf("") }
    var notice by rememberSaveable { mutableStateOf<String?>(null) }
    var decoding by remember { mutableStateOf(false) }
    val validManual = manual.trim().length in 1..300 && manual.trim().none { it.isISOControl() }

    fun submitCode(raw: String) {
        val code = raw.trim()
        if (code.length !in 1..300 || code.any { it.isISOControl() }) {
            notice = "Enter a barcode, SKU or product link of 1 to 300 characters."
            return
        }
        keyboard?.hide()
        focus.clearFocus()
        notice = null
        openPage("barcode-result", "code=" + Uri.encode(code))
    }

    val camera = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val code = if (result.resultCode == Activity.RESULT_OK) result.data?.getStringExtra(BarcodeScannerActivity.RESULT_BARCODE) else null
        if (!code.isNullOrBlank()) submitCode(code)
        else notice = "No camera scan was returned. You can choose a photo or enter the code."
    }
    val photo = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch {
            decoding = true
            notice = null
            try {
                val codes = decodeLocalPhoto(context.applicationContext, uri)
                when (codes.size) {
                    0 -> notice = "No legible barcode or QR code was found in this photo."
                    1 -> submitCode(codes.single())
                    else -> notice = "More than one code was found. Choose a photo containing just one code, or enter it manually."
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (_: Exception) {
                notice = "Could not read this photo. Try another image or enter the code."
            } finally {
                decoding = false
            }
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = { Text(title, fontWeight = FontWeight.Bold, fontSize = 19.sp) },
                navigationIcon = {
                    if (onBack != null) IconButton(onClick = onBack) {
                        Icon(ZylodIcons.glyph("ArrowBack"), "Go back")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp).testTag("native-barcode-scanner"),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    Modifier.padding(18.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(
                        Modifier.size(94.dp).clip(RoundedCornerShape(24.dp))
                            .background(MaterialTheme.colorScheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(ZylodIcons.glyph("Scan"), null, Modifier.size(48.dp),
                            tint = MaterialTheme.colorScheme.primary)
                    }
                    Text("Scan a product code", fontSize = 20.sp, fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center)
                    Text("Align a single barcode or QR code in your camera, or choose a photo.",
                        fontSize = 13.sp, lineHeight = 19.sp, textAlign = TextAlign.Center,
                        color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(
                        onClick = {
                            notice = null
                            try {
                                camera.launch(Intent(context, BarcodeScannerActivity::class.java))
                            } catch (_: Exception) {
                                notice = "Camera is unavailable. Enter the code or choose a photo."
                            }
                        },
                        enabled = !decoding,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("barcode-camera"),
                        shape = RoundedCornerShape(13.dp),
                    ) {
                        Icon(ZylodIcons.glyph("AddAPhoto"), null, Modifier.size(21.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Scan with camera", fontWeight = FontWeight.SemiBold)
                    }
                    OutlinedButton(
                        onClick = { photo.launch(arrayOf("image/*")) },
                        enabled = !decoding,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("barcode-photo"),
                        shape = RoundedCornerShape(13.dp),
                    ) {
                        if (decoding) CircularProgressIndicator(Modifier.size(19.dp), strokeWidth = 2.dp)
                        else Icon(ZylodIcons.glyph("Upload"), null, Modifier.size(21.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(if (decoding) "Reading photo…" else "Choose barcode photo")
                    }
                    Text("Photo decoding happens on this device.", fontSize = 11.sp,
                        textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            notice?.let {
                Surface(color = MaterialTheme.colorScheme.errorContainer, shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth().testTag("barcode-notice")) {
                    Text(it, color = MaterialTheme.colorScheme.onErrorContainer, fontSize = 13.sp,
                        modifier = Modifier.padding(12.dp))
                }
            }
            Text("Enter code manually", fontSize = 16.sp, fontWeight = FontWeight.Bold)
            OutlinedTextField(
                value = manual,
                onValueChange = { manual = it; notice = null },
                label = { Text("Barcode, SKU or product link") },
                singleLine = true,
                isError = manual.isNotBlank() && !validManual,
                supportingText = if (manual.isNotBlank() && !validManual) {
                    { Text("Enter 1 to 300 characters without line breaks.") }
                } else null,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { if (validManual && !decoding) submitCode(manual) }),
                modifier = Modifier.fillMaxWidth().testTag("barcode-manual-code"),
                shape = RoundedCornerShape(13.dp),
            )
            Button(onClick = { submitCode(manual) }, enabled = validManual && !decoding,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("barcode-lookup"),
                shape = RoundedCornerShape(13.dp)) {
                Icon(ZylodIcons.glyph("Search"), null, Modifier.size(19.dp))
                Spacer(Modifier.width(8.dp))
                Text("Find exact product")
            }
            TextButton(onClick = { keyboard?.hide(); focus.clearFocus(); openPage("search-home", "") },
                modifier = Modifier.fillMaxWidth()) { Text("Search the catalog instead") }
        }
    }
}

/** Decoded values are exact and local. The scanner closes even if the
 * composing screen has been left; no asynchronous result navigates later. */
private suspend fun decodeLocalPhoto(context: Context, uri: Uri): List<String> = withContext(Dispatchers.IO) {
    val image = InputImage.fromFilePath(context, uri)
    suspendCancellableCoroutine { continuation ->
        val scanner = BarcodeScanning.getClient(
            BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_ALL_FORMATS).build(),
        )
        try {
            scanner.process(image).addOnCompleteListener { task ->
                try {
                    if (continuation.isActive) {
                        if (task.isSuccessful) {
                            continuation.resume(task.result.orEmpty().mapNotNull { it.rawValue?.trim()?.takeIf(String::isNotBlank) }.distinct())
                        } else continuation.resumeWithException(task.exception ?: IllegalStateException("Photo decoding failed"))
                    }
                } finally {
                    scanner.close()
                }
            }
        } catch (error: Exception) {
            scanner.close()
            if (continuation.isActive) continuation.resumeWithException(error)
        }
    }
}
