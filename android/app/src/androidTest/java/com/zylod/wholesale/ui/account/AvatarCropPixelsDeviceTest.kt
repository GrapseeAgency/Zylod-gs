package com.zylod.wholesale.ui.account
import android.graphics.*
import android.media.ExifInterface
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayInputStream
@RunWith(AndroidJUnit4::class)
class AvatarCropPixelsDeviceTest{
 @Test fun panChoosesActualPixelsAndJpegIsSquareMetadataFree(){
   val src=Bitmap.createBitmap(180,96,Bitmap.Config.ARGB_8888)
   try{Canvas(src).apply{drawColor(Color.RED);drawRect(90f,0f,180f,96f,Paint().apply{color=Color.BLUE})}
    for((x,blue) in listOf(0f to false,1f to true)){
     val crop=cropAvatarPixels(src,AvatarCrop(2f,x,.5f));try{val b=encodeReviewedAvatar(crop);val v=BitmapFactory.decodeByteArray(b,0,b.size)
      assertEquals(48,v.width);assertEquals(48,v.height);val c=v.getPixel(24,24);assertEquals(blue,Color.blue(c)>Color.red(c));v.recycle()
      val exif=ExifInterface(ByteArrayInputStream(b));assertNull(exif.getAttribute(ExifInterface.TAG_GPS_LATITUDE));assertNull(exif.getAttribute(ExifInterface.TAG_IMAGE_DESCRIPTION))
     }finally{crop.recycle()}
    }
   }finally{src.recycle()}
 }
}
