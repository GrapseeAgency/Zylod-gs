package com.zylod.wholesale.ui.finance

import java.math.BigDecimal

internal fun reportScope(query:String):EarningsWindow? {
    val raw=query.trim().removePrefix("?")
    if(raw.isEmpty())return EarningsWindow("month")
    val map=mutableMapOf<String,String>()
    for(pair in raw.split("&")){
        val k=pair.substringBefore("=");val v=pair.substringAfter("=","")
        if(k !in setOf("period","from","to") || v.isEmpty() || map.put(k,v)!=null)return null
    }
    return EarningsWindow(map["period"]?:return null,map["from"],map["to"]).takeIf{it.valid()}
}
internal fun EarningsWindow.reportQuery():String{
    require(valid());return "period="+mode+(if(mode=="custom")"&from="+from+"&to="+to else "")
}
/** User-requested local summary of the authenticated snapshot, not an issued invoice or a bank statement.
 * No supplier/customer fields or arbitrary spreadsheet formulas are exported. Unknown totals remain blank. */
internal fun supplierReportCsv(v:SupplierEarnings,w:EarningsWindow):String{
    require(v.valid(w))
    fun n(a:Double?)=a?.let{BigDecimal.valueOf(it).setScale(2).toPlainString()}.orEmpty()
    return buildString{
        append("\uFEFFধরন,শুরু_ঢাকা,শেষ_ঢাকা,মুদ্রা,নিশ্চিত_অংশ,মোট,রেকর্ড,অসম্পূর্ণ\r\n")
        fun row(label:String,from:String?,to:String?,m:SupplierMeasure){
            append(listOf(label,from.orEmpty(),to.orEmpty(),"BDT",n(m.knownAmount),n(m.total),m.recordCount,m.unknownCount).joinToString(",")).append("\r\n")
        }
        row("পণ্য ও পরিবহন বুকিং",v.period.from,v.period.to,v.bookedGoodsAndFreight)
        row("ওয়ালেট পোস্টিং",v.period.from,v.period.to,v.postedWalletReleases)
        row("কর্মকর্তার নথিভুক্ত বাহ্যিক পেআউট",v.period.from,v.period.to,v.recordedExternalPayouts)
        for(d in v.dailyBooked)row("দৈনিক নথিভুক্ত বিক্রয়",d.day,d.day,d.measure())
        append("নিট লাভ বা কমিশন নথিভুক্ত নয়,,,,,,,\r\n")
    }
}
