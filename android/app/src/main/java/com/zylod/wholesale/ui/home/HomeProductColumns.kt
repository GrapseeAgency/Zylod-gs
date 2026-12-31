package com.zylod.wholesale.ui.home

/** The reference uses two columns on a default-size phone. With large system
 * type, fewer wider cards preserve full Bangla pack/price/MOQ rather than
 * shrinking the text or clipping it behind the 48dp buying control. */
internal fun homeProductColumns(widthDp:Float,fontScale:Float):Int{
    val reference=when{widthDp>=760f->4;widthDp>=600f->3;else->2}
    return if(fontScale>=1.45f) (reference-1).coerceAtLeast(1) else reference
}
