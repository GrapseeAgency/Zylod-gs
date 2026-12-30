package com.zylod.wholesale.ui.catalog

import java.math.BigDecimal
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

internal val catalogSortFields=setOf("createdAt","basePrice","name","soldCount","ratingAvg","reviewCount","stockQuantity","moq","updatedAt")
internal enum class CatalogFilterIssue{Category,Parameters,Price,Quantity,Sort,Page}
private fun ascii(value:String)=value.trim().map{if(it in '০'..'৯')'0'+(it-'০') else it}.joinToString("")
private fun number(value:String?):BigDecimal? {
    if(value==null)return null
    val raw=ascii(value)
    if(raw.length>36 || !Regex("(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})*,[0-9]{3})(?:\\.[0-9]+)?").matches(raw))return null
    val n=raw.replace(",","").toBigDecimalOrNull() ?: return null
    return n.takeIf{it<=BigDecimal("9007199254740991") && BigDecimal.valueOf(it.toDouble()).compareTo(it)==0}
}
internal fun catalogFilterIssue(q:BrowseCatalogQuery):CatalogFilterIssue?{
    if(q.malformed)return CatalogFilterIssue.Parameters
    if(q.categoryRequired && q.category.isNullOrBlank() && q.categoryId.isNullOrBlank())return CatalogFilterIssue.Category
    if(q.sortBy !in catalogSortFields || q.sortOrder !in setOf("asc","desc"))return CatalogFilterIssue.Sort
    if(q.startPage !in 1..1000000 || q.limit !in 1..100)return CatalogFilterIssue.Page
    val lo=number(q.minPrice);val hi=number(q.maxPrice)
    if((q.minPrice!=null&&lo==null)||(q.maxPrice!=null&&hi==null)||(lo!=null&&hi!=null&&lo>hi))return CatalogFilterIssue.Price
    val qty=number(q.maxMoq)
    if(q.maxMoq!=null && (qty==null || qty.signum()<=0))return CatalogFilterIssue.Quantity
    return null
}
internal fun BrowseCatalogQuery.wire(page:Int):Map<String,String>{
    require(valid && page>=startPage)
    return buildMap {
        put("sortBy",sortBy);put("sortOrder",sortOrder);put("page",page.toString());put("limit",limit.toString())
        listOf("category" to category,"categoryId" to categoryId,"search" to search,"brand" to brand,"supplier" to supplier,"supplierId" to supplierId).forEach{(k,v)->v?.let{put(k,it)}}
        listOf("minPrice" to minPrice,"maxPrice" to maxPrice,"moq" to maxMoq).forEach{(k,v)->number(v)?.let{put(k,it.stripTrailingZeros().toPlainString())}}
        if(clearance)put("clearance","true")
        if(seasonal)put("seasonal","true")
    }
}
internal fun parseCatalogQuery(raw:String,categoryRequired:Boolean):BrowseCatalogQuery {
    var malformed=false
    val values=linkedMapOf<String,String>()
    fun decode(s:String)=URLDecoder.decode(s,StandardCharsets.UTF_8.name()).trim()
    val accepted=setOf("category","categorySlug","categoryId","search","q","brand","supplier","supplierId","minPrice","maxPrice","moq","maxMoq","sortBy","sortOrder","page","limit","clearance","seasonal")
    raw.removePrefix("?").split("&").filter{it.isNotBlank()}.forEach{part->
        try{
            val k=decode(part.substringBefore('='));val v=decode(part.substringAfter('=',""))
            if(k in accepted && v.isNotEmpty()){if(values[k]!=null&&values[k]!=v)malformed=true;values[k]=v}
            if(k=="certification")malformed=true // never claim an unapplied certification
        }catch(_:IllegalArgumentException){malformed=true}
    }
    fun alias(a:String,b:String):String?{if(values[a]!=null&&values[b]!=null&&values[a]!=values[b])malformed=true;return values[a]?:values[b]}
    fun positive(k:String,default:Int)=values[k]?.let{v->ascii(v).takeIf{it.matches(Regex("[0-9]+"))}?.toIntOrNull()?:-1}?:default
    fun flag(k:String):Boolean{if(values[k]!=null && values[k] !in setOf("true","false"))malformed=true;return values[k]=="true"}
    return BrowseCatalogQuery(category=alias("category","categorySlug"),search=alias("search","q"),brand=values["brand"],categoryRequired=categoryRequired,
        categoryId=values["categoryId"],sortBy=values["sortBy"]?:"soldCount",sortOrder=values["sortOrder"]?:"desc",startPage=positive("page",1),limit=positive("limit",20),
        minPrice=values["minPrice"],maxPrice=values["maxPrice"],maxMoq=alias("moq","maxMoq"),supplier=values["supplier"],supplierId=values["supplierId"],
        clearance=flag("clearance"),seasonal=flag("seasonal"),malformed=malformed)
}

internal fun BrowseCatalogQuery.route():String=wire(startPage).entries.joinToString("&"){(k,v)->
    java.net.URLEncoder.encode(k,"UTF-8")+"="+java.net.URLEncoder.encode(v,"UTF-8")
}
