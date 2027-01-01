package com.zylod.wholesale.ui.finance

import java.net.URLDecoder
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

internal data class StatementFilters(val status:String="all",val period:String="all",val from:String?=null,val to:String?=null,val orderNumber:String?=null){
    fun valid():Boolean{
        if(status !in setOf("all","awaiting_payment","paid","partial","refunded") || period !in setOf("all","last30","custom"))return false
        if(orderNumber!=null&&(orderNumber.isBlank() || orderNumber!=orderNumber.trim() || orderNumber.length>190 || orderNumber.any{it.isISOControl()}))return false
        if(period!="custom")return from==null&&to==null
        return from!=null && to!=null && statementDay(from)==from && statementDay(to)==to && from<=to
    }
}
internal fun statementDay(raw:String):String?{
    val day=raw.trim().map{if(it in '০'..'৯')('0'.code+it.code-'০'.code).toChar()else it}.joinToString("")
    if(!Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(day))return null
    val f=SimpleDateFormat("yyyy-MM-dd",Locale.US).apply{isLenient=false;timeZone=TimeZone.getTimeZone("Asia/Dhaka")}
    return runCatching{day.takeIf{f.format(f.parse(it)!!)==it}}.getOrNull()
}
internal fun statementQuery(q:String):StatementFilters?{
    if(q.isBlank())return StatementFilters()
    val fields=mutableMapOf<String,String>()
    for(part in q.removePrefix("?").split("&")){
        if(part.count{it=='='}!=1)return null
        val k=part.substringBefore('=');val v=runCatching{URLDecoder.decode(part.substringAfter('='),"UTF-8")}.getOrNull()?:return null
        if(k !in setOf("status","period","from","to","orderNumber") || fields.put(k,v)!=null)return null
    }
    return StatementFilters(fields["status"]?:"all",fields["period"]?:"all",fields["from"],fields["to"],fields["orderNumber"]).takeIf{it.valid()}
}
