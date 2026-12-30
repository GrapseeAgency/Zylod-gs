package com.zylod.wholesale.ui.finance

import android.graphics.Color
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import java.io.OutputStream

/** Multi-page vector PDF using Android's shaping and fallback fonts. Keep
 * wrapped lines intact; do not rasterize a phone screenshot or truncate the order. */
internal fun writeStatementPdf(output:OutputStream,title:String,rows:List<Pair<String,String>>,notice:String):Int {
    require(rows.isNotEmpty())
    val pdf=PdfDocument()
    var page:PdfDocument.Page?=null
    var n=0
    var y=0
    try {
        fun next(){
            page?.let{pdf.finishPage(it)};page=null
            n++;page=pdf.startPage(PdfDocument.PageInfo.Builder(595,842,n).create());y=40
            val footer=Paint(Paint.ANTI_ALIAS_FLAG).apply{color=Color.DKGRAY;textSize=10f}
            page!!.canvas.drawText(n.toString(),538f,817f,footer)
        }
        fun paragraph(text:String,size:Float,bold:Boolean){
            val paint=TextPaint(Paint.ANTI_ALIAS_FLAG).apply{textSize=size;color=Color.BLACK;isFakeBoldText=bold}
            val layout=StaticLayout.Builder.obtain(text,0,text.length,paint,515)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(true).build()
            var start=0
            while(start<layout.lineCount){
                if(page==null || y+layout.getLineBottom(start)-layout.getLineTop(start)>797)next()
                var end=start+1
                while(end<layout.lineCount && y+layout.getLineBottom(end)-layout.getLineTop(start)<=797)end++
                val top=layout.getLineTop(start)
                val height=layout.getLineBottom(end-1)-top
                val canvas=page!!.canvas;canvas.save()
                canvas.clipRect(40,y,555,y+height);canvas.translate(40f,(y-top).toFloat());layout.draw(canvas);canvas.restore()
                y+=height;start=end
            }
            y+=7
        }
        paragraph(title,19f,true)
        for((name,value) in rows)paragraph("$name: $value",12f,false)
        paragraph(notice,11f,false)
        page?.let{pdf.finishPage(it)};page=null
        pdf.writeTo(output)
        return n
    }finally{page?.let{pdf.finishPage(it)};pdf.close()}
}
