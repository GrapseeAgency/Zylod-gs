package com.zylod.wholesale.ui.suppliercore

import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.orderdetail.recordedBasis
import com.zylod.wholesale.ui.orderdetail.recordedMoney
import com.zylod.wholesale.ui.orderdetail.recordedNumber

internal fun pickingFacts(identity:SellerPickingIdentity?,catalogLabel:String?,basis:OrderDetailPurchaseBasis?,quantity:Double?,total:Double?):List<String> = buildList {
    val original=identity?.takeIf {it.evidence=="order_time"}
    val title=original?.productName?.takeIf(String::isNotBlank)
    add(title ?: catalogLabel?.takeIf(String::isNotBlank)?.let {"Current listing name: "+it} ?: "Product name unavailable")
    when(original?.optionEvidence) {
        "recorded_option" -> add(original.variantLabel?.takeIf(String::isNotBlank)?.let {"Recorded option: "+it} ?: "Original option label not recorded")
        "listing_only" -> add("Listing only · no variant selected")
        else -> add("Original option not recorded")
    }
    val sku=original?.recordedSku?.takeIf(String::isNotBlank)
    if(sku!=null) add("Recorded SKU: "+sku) else add("Original SKU not recorded")
    original?.productSku?.takeIf {it.isNotBlank() && it!=sku}?.let {add("Listing SKU: "+it)}
    original?.variantSku?.takeIf {it.isNotBlank() && it!=sku}?.let {add("Option SKU: "+it)}
    val pack=basis.recordedBasis()
    add("Ordered: "+when {
        pack==null -> recordedNumber(quantity)+" · original unit unknown"
        quantity==null -> "Quantity not recorded · "+pack.unit
        else -> pack.quantity(quantity)
    })
    if(pack?.bundleSize!=null) add(pack.description)
    add("Line goods: "+recordedMoney(total))
}

internal fun SellerQuantitySummary.displayGroups():List<String> = buildList {
    if(lineCount<0 || unaggregatedLineCount !in 0..lineCount || groups.any {it.lineCount==null || it.lineCount<=0} ||
        groups.sumOf {it.lineCount?.toLong() ?: 0L}+unaggregatedLineCount != lineCount.toLong()) {
        add("Quantity summary unavailable; check individual lines");return@buildList
    }
    var unidentified=unaggregatedLineCount
    groups.forEach {g ->
        val basis=recordedBasis(g.unit,g.baseUnit,g.bundleSize);val raw=g.quantity
        if (basis!=null && raw!=null && raw.matches(Regex("[0-9]+(?:[.][0-9]{1,2})?")) && raw.toBigDecimalOrNull()?.signum()==1) {
            add(raw+" "+(if(basis.unit=="bundle" && raw.toBigDecimal().compareTo(java.math.BigDecimal.ONE)!=0) "bundles" else basis.unit)+
                (basis.bundleSize?.let {" ("+recordedNumber(it)+" "+basis.baseUnit+" each)"}.orEmpty()))
        } else unidentified+=g.lineCount?:0
    }
    if(unidentified>0) add(unidentified.toString()+" line(s) without comparable original units")
}

internal fun SellerPickOrder.shipmentsFor(expectedOrder:String,shipment:String?):List<SellerPickShipment>? {
    if(id!=expectedOrder) return null
    return if(shipment==null) subOrders.takeIf {it.isNotEmpty()} else subOrders.singleOrNull {it.id==shipment}?.let(::listOf)
}
