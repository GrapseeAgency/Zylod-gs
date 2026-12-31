package com.zylod.wholesale.ui.account
import android.graphics.*
import java.io.ByteArrayOutputStream
/** Only the exact previewed crop is uploaded; camera, picker filenames and original metadata stay off the wire. */
internal fun cropAvatarPixels(upright:Bitmap,crop:AvatarCrop):Bitmap{
 val r=crop.window(upright.width,upright.height);val edge=r.side.coerceAtMost(1024)
 return Bitmap.createBitmap(edge,edge,Bitmap.Config.ARGB_8888).also{result->
  Canvas(result).apply{drawColor(Color.WHITE);drawBitmap(upright,Rect(r.x,r.y,r.x+r.side,r.y+r.side),Rect(0,0,edge,edge),Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))}
 }
}
internal fun encodeReviewedAvatar(square:Bitmap):ByteArray=ByteArrayOutputStream().use{
 require(square.width==square.height&&square.width in 1..1024);check(square.compress(Bitmap.CompressFormat.JPEG,90,it));it.toByteArray().also{b->require(b.size in 1..4*1024*1024)}
}
