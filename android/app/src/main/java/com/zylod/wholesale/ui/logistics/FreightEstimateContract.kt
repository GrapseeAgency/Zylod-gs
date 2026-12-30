package com.zylod.wholesale.ui.logistics

import com.zylod.wholesale.data.api.FreightEstimateEnvelope
import com.zylod.wholesale.data.api.FreightRateRecord
import java.math.BigDecimal

internal data class FreightInputs(val district:String,val weight:Double,val subtotal:Double?)
internal enum class FreightIssue{ District,Weight,Subtotal }
internal sealed interface FreightDraft {
    data class Invalid(val issue:FreightIssue):FreightDraft
    data class Valid(val input:FreightInputs):FreightDraft
}
private fun exactDecimal(raw:String):BigDecimal? {
    val v=raw.trim().map{c->if(c in '০'..'৯') ('0'.code+c.code-'০'.code).toChar() else c}.joinToString("")
    if(v.isEmpty() || v.length>38)return null
    // Separate legal grouping from malformed input rather than stripping arbitrary commas.
    val whole=v.substringBefore('.')
    if(',' in whole && !Regex("(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})*,[0-9]{3})").matches(whole))return null
    if(!Regex("(?:[0-9][0-9,]*(?:\\.[0-9]+)?|\\.[0-9]+)").matches(v))return null
    val n=v.replace(",","").toBigDecimalOrNull() ?: return null
    val d=n.toDouble()
    return n.takeIf { d.isFinite() && BigDecimal.valueOf(d).compareTo(it)==0 }
}
internal fun freightDraft(district:String,weight:String,subtotal:String):FreightDraft{
    val dest=district.trim()
    if(dest.isBlank()||dest.any(Char::isISOControl))return FreightDraft.Invalid(FreightIssue.District)
    val kg=exactDecimal(weight)?.takeIf{it >= BigDecimal.ZERO && it<=BigDecimal("100000")} ?: return FreightDraft.Invalid(FreightIssue.Weight)
    val goods=if(subtotal.isBlank())null else exactDecimal(subtotal)?.takeIf{it>=BigDecimal.ZERO && it.stripTrailingZeros().scale()<=2}
        ?: return FreightDraft.Invalid(FreightIssue.Subtotal)
    return FreightDraft.Valid(FreightInputs(dest,kg.toDouble(),goods?.toDouble()))
}
internal fun volumetricChargeable(actual:String,l:String,w:String,h:String):String?{
    val actualKg=if(actual.isBlank())BigDecimal.ZERO else exactDecimal(actual) ?: return null
    val dims=listOf(l,w,h).map{exactDecimal(it)?.takeIf { n -> n>BigDecimal.ZERO } ?: return null}
    val volume=dims.reduce(BigDecimal::multiply).divide(BigDecimal("5000"))
    val chosen=actualKg.max(volume)
    return chosen.stripTrailingZeros().toPlainString().takeIf { freightDraft("preview",it,"") is FreightDraft.Valid }
}
internal sealed interface FreightResult{
    data object Unrequested:FreightResult
    data object Loading:FreightResult
    data object Conflict:FreightResult
    data object Limited:FreightResult
    data object Failed:FreightResult
    data object NoRates:FreightResult
    data class Quoted(val input:FreightInputs,val rows:List<FreightRateRecord>):FreightResult
}
internal fun freightResult(input:FreightInputs,status:Int,body:FreightEstimateEnvelope?):FreightResult{
    if(status==429)return FreightResult.Limited
    if(status==409)return FreightResult.Conflict
    val rows=body?.data
    if(status !in 200..299||body?.success!=true||body.district!=input.district||body.weightKg!=input.weight||
        body.subtotal!=(input.subtotal?:0.0)||rows==null||body.count!=rows.size)return FreightResult.Failed
    if(rows.isEmpty())return FreightResult.NoRates
    if(rows.distinctBy { it.rateId }.size!=rows.size || rows.any {
        it.rateId.isNullOrBlank() || it.zoneId.isNullOrBlank() || it.methodId.isNullOrBlank() || it.methodName.isNullOrBlank() ||
            it.price==null || !it.price.isFinite() || it.price<0 || it.freeShipping==null || (it.freeShipping && it.price!=0.0)
    })return FreightResult.Failed
    return FreightResult.Quoted(input,rows)
}
