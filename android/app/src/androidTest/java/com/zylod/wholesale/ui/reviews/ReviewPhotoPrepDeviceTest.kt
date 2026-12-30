package com.zylod.wholesale.ui.reviews

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.ExifInterface
import androidx.core.content.FileProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayInputStream
import java.io.File

@RunWith(AndroidJUnit4::class)
class ReviewPhotoPrepDeviceTest {
    @Test fun pixelsRotateAndOriginalMetadataDoesNotLeaveTheDevice()=runBlocking{
        assertEquals(listOf("http://10.0.2.2:3000"),com.zylod.wholesale.BuildConfig.SERVER_ENDPOINTS.toList())
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val dir=File(context.cacheDir,"captures").apply{mkdirs()}
        val f=File.createTempFile("review_fixture_",".jpg",dir)
        try{
            val bmp=Bitmap.createBitmap(32,12,Bitmap.Config.ARGB_8888)
            bmp.eraseColor(Color.rgb(41,101,162))
            f.outputStream().use{assertTrue(bmp.compress(Bitmap.CompressFormat.JPEG,95,it))};bmp.recycle()
            val exif=ExifInterface(f.absolutePath)
            exif.setAttribute(ExifInterface.TAG_ORIENTATION,"6");exif.setAttribute(ExifInterface.TAG_IMAGE_DESCRIPTION,"disposable metadata marker")
            exif.saveAttributes()
            val uri=FileProvider.getUriForFile(context,context.packageName+".fileprovider",f)
            val bytes=prepareReviewPhoto(context,uri)
            val output=BitmapFactory.decodeByteArray(bytes,0,bytes.size)
            assertEquals(12,output.width);assertEquals(32,output.height);output.recycle()
            val metadata=ExifInterface(ByteArrayInputStream(bytes))
            assertNull(metadata.getAttribute(ExifInterface.TAG_IMAGE_DESCRIPTION));assertNotEquals(6,metadata.getAttributeInt(ExifInterface.TAG_ORIENTATION,1))
            assertTrue(samePreparedPhoto(PendingPhotoRef("fixture",bytes.size,photoDigest(bytes)),bytes))
        }finally{f.delete()}
    }
}
