package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.data.api.CommercialDocument
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Android's actual PDF writer and renderer, on synthetic data only. */
@RunWith(AndroidJUnit4::class)
class CommercialStatementPdfDeviceTest {
    @Test fun longBengaliDocumentSpansReadablePagesWithoutDroppingLastLine(){
        val ctx=InstrumentationRegistry.getInstrumentation().targetContext
        val file=File(ctx.cacheDir,"synthetic-commercial-statement.pdf")
        try{
            val rows=(1..140).map{"পাইকারি অর্ডার $it" to "মূল বান্ডিল (১২ পিস) · ৳১২.২৫"}
            val count=file.outputStream().use{writeStatementPdf(it,"পাইকারি অর্ডারের বিবরণী",rows,"এই বিবরণী ভ্যাট চালান নয়। QA FINAL LINE")}
            assertTrue(count>2)
            val original=file.readBytes()
            val selected=StatementPdfPayload(CommercialDocument(id="fixture"),true,count,original)
            val preview=renderStatementPage(ctx.cacheDir,selected,count-1)
            try { assertEquals(595,preview.width);assertEquals(842,preview.height) } finally { preview.recycle() }
            val delivered=java.io.ByteArrayOutputStream()
            selected.writeTo(delivered)
            assertArrayEquals(original,delivered.toByteArray())
            assertTrue(ctx.cacheDir.listFiles()?.none{it.name.startsWith("zylod-statement-preview-")}==true)
            ParcelFileDescriptor.open(file,ParcelFileDescriptor.MODE_READ_ONLY).use{fd->PdfRenderer(fd).use{pdf->
                assertEquals(count,pdf.pageCount)
                for(i in listOf(0,count-1))pdf.openPage(i).use{page->
                    assertEquals(595,page.width);assertEquals(842,page.height)
                    val bitmap=Bitmap.createBitmap(page.width,page.height,Bitmap.Config.ARGB_8888)
                    try{
                        bitmap.eraseColor(Color.WHITE);page.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                        var ink=0
                        for(y in 38 until 795 step 2)for(x in 36 until 554 step 2)if(Color.red(bitmap.getPixel(x,y))<180)ink++
                        assertTrue("Expected document body on page "+(i+1),ink>20)
                    }finally{bitmap.recycle()}
                }
            }}
        }finally{file.delete()}
    }
}
