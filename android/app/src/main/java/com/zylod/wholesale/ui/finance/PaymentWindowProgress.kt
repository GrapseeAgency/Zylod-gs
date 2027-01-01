package com.zylod.wholesale.ui.finance

internal data class PaymentWindowRequest(val window:Int,val cursor:String){
 /** Null means keep the request: Compose can observe the request before the VM's reading=true emission. */
 fun result(loaded:Int,reading:Boolean,code:Int?,currentCursor:String?):Int?=when{
    reading->null
    code!=null->-1
    window>0&&window*20<loaded->window
    currentCursor!=cursor->-1
    else->null
 }
}
