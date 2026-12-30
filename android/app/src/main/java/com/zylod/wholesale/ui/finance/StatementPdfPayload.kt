package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.data.api.CommercialDocument
import java.io.OutputStream

/** Kept in process memory only. The document picker and preview consume the
 * exact same PDF bytes, independent of later navigation, locale or repaint. */
internal class StatementPdfPayload(
    val document: CommercialDocument,
    val bangla: Boolean,
    val pages: Int,
    contents: ByteArray,
) {
    private val bytes=contents.copyOf()
    init { require(pages > 0 && bytes.isNotEmpty()) }
    fun writeTo(out: OutputStream) { out.write(bytes) }
}
