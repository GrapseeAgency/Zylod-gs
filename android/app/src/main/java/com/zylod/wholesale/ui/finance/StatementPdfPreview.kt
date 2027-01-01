package com.zylod.wholesale.ui.finance

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** Android needs a seekable file descriptor to render a PDF page. The
 * adapter is app-private, never a shared URI, and is removed after rendering. */
internal fun renderStatementPage(cacheDir: File, pdf: StatementPdfPayload, index: Int): Bitmap {
    require(index in 0 until pdf.pages)
    val staging = File.createTempFile("zylod-statement-preview-", ".pdf", cacheDir)
    try {
        staging.outputStream().use(pdf::writeTo)
        ParcelFileDescriptor.open(staging, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
            PdfRenderer(fd).use { renderer ->
                check(renderer.pageCount == pdf.pages)
                renderer.openPage(index).use { page ->
                    val image = Bitmap.createBitmap(page.width, page.height, Bitmap.Config.ARGB_8888)
                    image.eraseColor(Color.WHITE)
                    try { page.render(image, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY) }
                    catch (t: Throwable) { image.recycle(); throw t }
                    return image
                }
            }
        }
    } finally { staging.delete() }
}

@Composable internal fun StatementPdfPreview(pdf: StatementPdfPayload, l: StatementLabels, onFailure: () -> Unit) {
    val dir = LocalContext.current.cacheDir
    var index by rememberSaveable(pdf.document.id, pdf.bangla) { mutableIntStateOf(0) }
    val page = index.coerceIn(0, pdf.pages-1)
    val pageLabel = l.t("পৃষ্ঠা", "Page") + " " + l.qty((page+1).toDouble()) + " / " + l.qty(pdf.pages.toDouble())
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(pageLabel, style=MaterialTheme.typography.titleSmall)
        key(pdf, page) {
            var bitmap by remember { mutableStateOf<Bitmap?>(null) }
            LaunchedEffect(pdf, page) {
                try { bitmap = withContext(Dispatchers.IO) { renderStatementPage(dir,pdf,page) } }
                catch (e: CancellationException) { throw e }
                catch (_: Exception) { onFailure() }
            }
            // Reserve the final PDF bounds from the first frame: delayed rasterization
            // must not move an already visible page control away from a finger or TalkBack.
            Box(Modifier.fillMaxWidth().aspectRatio(595f/842f),contentAlignment=Alignment.Center){
                val rendered=bitmap
                if (rendered==null) LinearProgressIndicator(Modifier.fillMaxWidth())
                else Image(rendered.asImageBitmap(),pageLabel,Modifier.fillMaxSize())
            }
        }
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            val previous=l.t("আগের পৃষ্ঠা","Previous page");val next=l.t("পরের পৃষ্ঠা","Next page")
            OutlinedButton(onClick={index=page-1},enabled=page>0,modifier=Modifier.weight(1f).heightIn(min=48.dp).semantics{contentDescription=previous}){Text(previous,Modifier.clearAndSetSemantics{})}
            OutlinedButton(onClick={index=page+1},enabled=page+1<pdf.pages,modifier=Modifier.weight(1f).heightIn(min=48.dp).semantics{contentDescription=next}){Text(next,Modifier.clearAndSetSemantics{})}
        }
    }
}
