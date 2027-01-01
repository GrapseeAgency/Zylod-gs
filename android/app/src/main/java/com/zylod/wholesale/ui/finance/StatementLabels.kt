package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.data.api.*
import java.math.BigDecimal
import java.text.NumberFormat
import java.util.Locale

/** Formats the recorded amounts, never parses a user-entered order or invents an issuer. */
internal class StatementLabels(val bn:Boolean) {
    fun t(bengali:String,english:String)=if(bn)bengali else english
    fun digits(text:String)=if(!bn)text else text.map{if(it in '0'..'9')('০'.code+it.code-'0'.code).toChar()else it}.joinToString("")
    private fun number(n:Double?,money:Boolean):String {
        if(n==null || !n.isFinite())return t("নথিভুক্ত নেই","Not recorded")
        val formatted=NumberFormat.getNumberInstance(Locale.forLanguageTag(if(bn)"bn-BD" else "en-BD")).apply{
            minimumFractionDigits=if(money)2 else 0
            maximumFractionDigits=if(money)2 else 8
        }.format(BigDecimal.valueOf(n))
        return if(money)"৳"+formatted else formatted
    }
    fun money(n:Double?)=number(n,true)
    fun issuedFile(d:CommercialDocument)=if(d.issuedPdfStatus=="no_issued_file_on_record")
        t("ইস্যু করা ফাইল রেকর্ডে নেই","No issued file on record")
        else t("ইস্যু করা ফাইল যাচাই করা যায়নি","Issued file not verified")
    fun copyFilename(d:CommercialDocument):String=
        d.invoiceNumber.replace(Regex("[^A-Za-z0-9._-]"),"_").take(80).ifBlank{"Zylod"}+"-statement-copy.pdf"
    fun qty(n:Double?)=number(n,false)
    fun orderDate(iso:String?):String? {
        if(iso==null || !Regex("""^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$""").matches(iso))return null
        return try{
            val utc=java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.ROOT).apply{timeZone=java.util.TimeZone.getTimeZone("UTC");isLenient=false}
            val local=java.text.SimpleDateFormat("dd MMM yyyy, HH:mm",Locale.forLanguageTag(if(bn)"bn-BD" else "en-BD")).apply{timeZone=java.util.TimeZone.getTimeZone("Asia/Dhaka")}
            utc.parse(iso)?.let(local::format)
        }catch(_:java.text.ParseException){null}
    }
    fun status(s:String?)=when(s){
        "paid"->t("পরিশোধিত","Paid");"unpaid"->t("অপরিশোধিত","Unpaid");"pending"->t("অপেক্ষমাণ","Pending");"partial"->t("আংশিক পরিশোধিত","Partially paid")
        "refunded"->t("ফেরত দেওয়া হয়েছে","Refunded");else->s?.takeIf{it.isNotBlank()}?:t("নথিভুক্ত নেই","Not recorded")
    }
    private fun unit(value:String)=if(!bn)value else when(value.lowercase()){"pcs","piece"->"পিস";"kg"->"কেজি";"bundle"->"বান্ডিল";"carton"->"কার্টন";"box"->"বাক্স";"dozen"->"ডজন";else->value}
    private fun basis(b:CommercialBasis?):String? {
        if(b==null || b.unit.isBlank() || b.baseUnit.isBlank())return null
        return if(b.bundleSize!=null && b.bundleSize>1 && b.unit=="bundle") "${unit(b.unit)} (${qty(b.bundleSize)} ${unit(b.baseUnit)})"
            else if(b.bundleSize==null && b.unit==b.baseUnit)unit(b.unit) else null
    }
    /** Compact registers must not pass a mutable catalog label off as
     * the name verified at purchase. The full detail has a separate fact. */
    fun compactLineName(line:CommercialLine):String{
        line.originalItem?.productName?.takeIf{it.isNotBlank()}?.let{return it}
        val label=line.productName?.takeIf{it.isNotBlank()} ?: line.name?.takeIf{it.isNotBlank()} ?: t("অর্ডার লাইন","Order line")
        return label+" · "+t("মূল পরিচয় যাচাই হয়নি","Order-time identity unverified")
    }
    fun facts(d:CommercialDocument)=buildList<Pair<String,String>> {
        add(t("ইনভয়েস","Statement") to d.invoiceNumber)
        add(t("অর্ডার","Order") to d.orderNumber)
        for(line in d.items){
            val i=line.originalItem
            add((i?.productName?:line.productName?:line.name?:t("অর্ডার লাইন","Order line")) to money(line.total))
            if(i==null)add(t("মূল পণ্যের পরিচয়","Original item identity") to t("যাচাই করা যায়নি","Not verified"))
            i?.variantLabel?.let{add(t("বিকল্প","Option") to it)}
            i?.variantSku?.let{add(t("বিকল্পের SKU","Option SKU") to it)}
            i?.productSku?.let{add(t("পণ্যের SKU","Listing SKU") to it)}
            if(i?.variantSku==null && i?.productSku==null)i?.recordedSku?.let{add(t("নথিভুক্ত SKU","Recorded SKU") to it)}
            val u=basis(line.originalBasis)
            add(t("পরিমাণ × একক মূল্য","Quantity × unit price") to "${qty(line.quantity)} × ${money(line.unitPrice)}${if(u!=null)" / "+u else ""}")
            if(u==null)add(t("মূল একক বা প্যাক","Original unit or pack") to t("যাচাই করা যায়নি","Not verified"))
        }
        add(t("পণ্যের উপমোট","Merchandise subtotal") to money(d.subtotal))
        add(t("অন্তর্ভুক্ত পরিবহন খরচ","Included freight") to money(d.freightEvidence?.includedAmount ?: d.shipping))
        if((d.freightEvidence?.separateShipments?:0)>0)add(t("আলাদা পরিবহন, মোটে নেই","Separate freight, excluded") to (qty(d.freightEvidence!!.separateShipments.toDouble())+t(" চালান"," shipment(s)")))
        if(d.freightEvidence==null)add(t("পরিবহনের শর্ত","Freight terms") to t("আলাদা খরচ যাচাই করা যায়নি","Separate freight not verified"))
        if(d.discount!=null && d.discount>0)add(t("নথিভুক্ত ছাড়","Recorded discount") to money(d.discount))
        if(d.otherCharge!=null && d.otherCharge>0)add(t("অতিরিক্ত নথিভুক্ত মূল্য","Additional recorded charge") to money(d.otherCharge))
        if(d.lineRoundingAdjustment!=null && d.lineRoundingAdjustment!=0.0)add(t("লাইন রাউন্ডিং","Line display rounding") to money(d.lineRoundingAdjustment))
        add(t("নথিভুক্ত মোট","Recorded total") to money(d.grandTotal))
        addAll(paymentFacts(d))
    }
    fun paymentMethod(value:String?):String?=value?.takeIf{it.isNotBlank()}?.split(",")?.joinToString(", "){raw->
        when(val method=raw.trim()){"bank_transfer"->t("ব্যাংক ট্রান্সফার","Bank transfer");"mobile_banking"->t("মোবাইল ব্যাংকিং","Mobile banking");"cod","cash_on_delivery"->t("ক্যাশ অন ডেলিভারি","Cash on delivery");"wallet"->t("ওয়ালেট","Wallet");else->method}
    }
    fun paymentFacts(d:CommercialDocument)=buildList<Pair<String,String>> {
        add(t("পুরো অর্ডারের পরিশোধ","Whole-order payment") to status(d.paymentStatus))
        if(d.documentType=="supplier_order_statement"){
            add(t("আপনার এসক্রোতে রাখা","Your escrow held") to money(d.heldSupplierProceeds));add(t("আপনার এসক্রো থেকে ছাড়া","Your escrow released") to money(d.releasedSupplierProceeds));add(t("আপনার তহবিল থেকে ফেরত","Refund funded by you") to money(d.refundedSupplierProceeds))
        }else{
            add(t("সফল প্রাপ্তি","Successful receipts") to money(d.verifiedReceived));add(t("নথিভুক্ত ফেরত","Recorded refunds") to money(d.verifiedRefunded))
            val mismatch=d.refundEvidenceStatus=="historical_or_unallocated" || when(d.paymentStatus){
                "paid"->d.balanceDue==null||d.balanceDue>0; "refunded"->(d.verifiedRefunded?:0.0)<=0
                "partial"->(d.verifiedReceived?:0.0)<=0||(d.balanceDue?:0.0)<=0
                "unpaid","pending"->(d.verifiedReceived?:0.0)>0; else->false}
            if(mismatch)add(t("হিসাব মেলেনি","Unreconciled status") to t("এই নথি দেখে আবার অর্থ দেবেন না।","Do not pay again based on this statement."))
            else add(t("নথিভুক্ত মূল্যের অবশিষ্ট","Balance against recorded charge") to money(d.balanceDue))
        }
    }
}
