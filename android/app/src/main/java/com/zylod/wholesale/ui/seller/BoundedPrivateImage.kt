package com.zylod.wholesale.ui.seller

import android.graphics.Bitmap
import android.graphics.BitmapFactory

internal fun boundedPrivateImage(data:ByteArray):Bitmap?{
   val o=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(data,0,data.size,o)
   if(o.outWidth<=0||o.outHeight<=0||o.outWidth.toLong()*o.outHeight>24_000_000L)return null
   var scale=1;while(maxOf(o.outWidth,o.outHeight)/scale>1400)scale*=2
   return BitmapFactory.decodeByteArray(data,0,data.size,BitmapFactory.Options().apply{inSampleSize=scale})
 }
