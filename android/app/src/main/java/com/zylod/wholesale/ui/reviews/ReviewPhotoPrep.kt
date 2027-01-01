package com.zylod.wholesale.ui.reviews

import android.content.Context
import android.graphics.*
import android.media.ExifInterface
import android.net.Uri
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Fresh JPEG pixels only. No source file name, EXIF coordinates or original byte stream is uploaded. */
internal suspend fun prepareReviewPhoto(context:Context,uri:Uri,maxInputBytes:Int=reviewPhotoMaxBytes,maxPixels:Long=256_000_000L,allowWebp:Boolean=true):ByteArray=withContext(Dispatchers.IO){
    require(uri.scheme=="content")
    val input=context.contentResolver.openInputStream(uri)?.use{boundedReviewPhoto(it,maxInputBytes)} ?: error("Unavailable")
    val opts=BitmapFactory.Options().apply{inJustDecodeBounds=true}
    BitmapFactory.decodeByteArray(input,0,input.size,opts)
    require((opts.outMimeType in setOf("image/jpeg","image/png") || allowWebp && opts.outMimeType=="image/webp") && opts.outWidth in 1..16000 && opts.outHeight in 1..16000 && opts.outWidth.toLong()*opts.outHeight<=maxPixels)
    // A still image is the contract. Reject a PNG animation or animated WebP instead of losing frames.
    if(opts.outMimeType=="image/webp")require(!hasPhotoChunk(input,"ANIM",12,true))
    if(opts.outMimeType=="image/png")require(!hasPhotoChunk(input,"acTL",8,false))
    var sample=1
    while(maxOf(opts.outWidth,opts.outHeight)/sample>2048)sample*=2
    val original=BitmapFactory.decodeByteArray(input,0,input.size,BitmapFactory.Options().apply{inSampleSize=sample})?:error("Unreadable")
    try{
        val dir=runCatching{ExifInterface(ByteArrayInputStream(input)).getAttributeInt(ExifInterface.TAG_ORIENTATION,1)}.getOrDefault(1)
        val mat=Matrix().apply{when(dir){
            2->setScale(-1f,1f);3->setRotate(180f);4->setScale(1f,-1f)
            5->{setRotate(90f);postScale(-1f,1f)};6->setRotate(90f)
            7->{setRotate(-90f);postScale(-1f,1f)};8->setRotate(-90f)
        }}
        val upright=Bitmap.createBitmap(original,0,0,original.width,original.height,mat,true)
        try{
            val clean=Bitmap.createBitmap(upright.width,upright.height,Bitmap.Config.ARGB_8888)
            try{
                Canvas(clean).apply{drawColor(Color.WHITE);drawBitmap(upright,0f,0f,Paint(Paint.FILTER_BITMAP_FLAG))}
                ByteArrayOutputStream().use{out->check(clean.compress(Bitmap.CompressFormat.JPEG,86,out));out.toByteArray().also{require(it.size in 1..reviewPhotoMaxBytes)}}
            }finally{clean.recycle()}
        }finally{if(upright!==original)upright.recycle()}
    }finally{original.recycle()}
}
internal fun boundedReviewPhoto(input:InputStream,maxBytes:Int=reviewPhotoMaxBytes):ByteArray{
    val b=ByteArray(16384);val out=ByteArrayOutputStream()
    while(true){val n=input.read(b);if(n<0)break;require(n>0 && out.size()+n<=maxBytes);out.write(b,0,n)}
    return out.toByteArray().also{require(it.isNotEmpty())}
}
private fun hasPhotoChunk(bytes:ByteArray,name:String,start:Int,little:Boolean):Boolean{
    var pos=start
    while(pos<=bytes.size-8){
        val type=pos+if(little)0 else 4
        if((0..3).all{bytes[type+it].toInt()==name[it].code})return true
        val off=pos+if(little)4 else 0
        var size=0L;for(i in 0..3){size=(size shl 8)+(bytes[off+if(little)3-i else i].toLong() and 255L)}
        val next=pos+size+(if(little)8+(size%2) else 12)
        require(next<=bytes.size && next>pos);pos=next.toInt()
    }
    return false
}
