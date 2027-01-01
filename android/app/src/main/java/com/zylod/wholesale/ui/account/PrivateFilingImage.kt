package com.zylod.wholesale.ui.account

import java.io.InputStream
import java.io.ByteArrayOutputStream
import java.security.MessageDigest

internal const val taxFileMax=5*1024*1024
internal val taxImageTypes=setOf("image/png","image/jpeg","image/webp")
internal fun readTaxImage(input:InputStream,limit:Int):ByteArray?{
 if(limit !in 1..taxFileMax)return null;val buf=ByteArray(8192);val out=ByteArrayOutputStream();while(true){val n=input.read(buf);if(n<0)break;if(n==0||out.size()+n>limit)return null;out.write(buf,0,n)};return out.toByteArray().takeIf{it.isNotEmpty()}
}
internal fun evidenceMime(a:ByteArray):String?=when{
 a.size>=8&&a.sliceArray(0..7).contentEquals(byteArrayOf(-119,80,78,71,13,10,26,10))->"image/png"
 a.size>=3&&a[0]==(-1).toByte()&&a[1]==(-40).toByte()&&a[2]==(-1).toByte()->"image/jpeg"
 a.size>=12&&a.copyOfRange(0,4).contentEquals("RIFF".toByteArray())&&a.copyOfRange(8,12).contentEquals("WEBP".toByteArray())->"image/webp"
 else->null
}
internal fun imageIdentity(key:String,a:ByteArray)=MessageDigest.getInstance("SHA-256").run{update(key.toByteArray());update(0.toByte());update(a);digest().joinToString(""){"%02x".format(it)}}
