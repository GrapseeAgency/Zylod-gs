package com.zylod.wholesale.ui.finance

import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.text.SimpleDateFormat
import kotlin.math.abs

internal fun validPostingCurrency(value:String?)=value==null||Regex("[A-Z]{3}").matches(value)

internal fun originalPostingCurrency(value:String?,source:String?):String?=value?.takeIf{validPostingCurrency(it)&&source in setOf("posting","order_debit")}

internal fun StatementLabels.ledgerMoney(value:Double?,currency:String?,signed:Boolean=false):String{
    if(value==null || !value.isFinite() || currency==null || !validPostingCurrency(currency) || runCatching{java.math.BigDecimal.valueOf(value).movePointRight(2).longValueExact()}.getOrNull()?.takeIf{it in -9007199254740991L..9007199254740991L}==null)return t("নথিভুক্ত নেই","Not recorded")
    val amount=money(abs(value)).removePrefix("৳")
    return (if(value<0)"−"else if(signed&&value>0)"+"else "")+(if(currency=="BDT")"৳" else "$currency ")+amount
}
internal fun StatementLabels.entryType(s:String?)=when(s){
    "deposit"->t("ওয়ালেট জমা","Wallet deposit");"withdrawal"->t("উত্তোলন","Withdrawal");"payment"->t("অর্ডার পেমেন্ট","Order payment")
    "refund"->t("রিফান্ড","Refund");"adjustment"->t("সমন্বয়","Adjustment");"cashback"->t("ক্যাশব্যাক","Cashback")
    "payout"->t("বিক্রেতার প্রাপ্তি","Seller proceeds");"credit"->t("ক্রেডিট","Credit");else->s?:t("নথিভুক্ত নেই","Not recorded")
}
internal fun ledgerDateRange(now:Long=System.currentTimeMillis()):Pair<String,String>{
    val zone=TimeZone.getTimeZone("Asia/Dhaka");val day=SimpleDateFormat("yyyy-MM-dd",Locale.US).apply{timeZone=zone}
    val cal=Calendar.getInstance(zone).apply{timeInMillis=now};val end=day.format(cal.time)
    cal.add(Calendar.DATE,-29);return day.format(cal.time) to end
}
internal fun ledgerValidDate(input:String):Boolean{
    if(input.isBlank())return true
    if(!Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(input))return false
    return runCatching{val f=SimpleDateFormat("yyyy-MM-dd",Locale.US).apply{isLenient=false;timeZone=TimeZone.getTimeZone("UTC")};f.parse(input)?.let{f.format(it)==input}==true}.getOrDefault(false)
}
internal fun ledgerLatinDigits(input:String)=input.map{if(it in '০'..'৯')('0'+(it-'০')) else it}.joinToString("")

/** Localize a calendar value only; record IDs, source references and API
 * dates remain verbatim and never acquire locale-dependent normalization. */
internal fun ledgerDisplayDate(iso:String,bn:Boolean)=if(!bn)iso else iso.map{if(it in '0'..'9')('০'+(it-'0'))else it}.joinToString("")
