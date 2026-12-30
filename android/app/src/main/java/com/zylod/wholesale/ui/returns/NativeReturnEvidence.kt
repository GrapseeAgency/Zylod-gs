package com.zylod.wholesale.ui.returns

import com.zylod.wholesale.data.api.*
import java.math.BigDecimal

private fun number(n:Double?)=n?.takeIf {it.isFinite() && it>=0}?.let(BigDecimal::valueOf)
private fun plain(n:BigDecimal?)=n?.stripTrailingZeros()?.toPlainString()
internal fun returnMoney(n:Double?)=plain(number(n))?.let {"৳"+it} ?: "amount not recorded"
private fun basis(b:OrderDetailPurchaseBasis?):String? {
    val u=b?.unit?.takeIf(String::isNotBlank) ?: return null;val base=b.baseUnit?.takeIf(String::isNotBlank) ?: return null
    if(b.bundleSize==null) return u.takeIf {u==base}
    val size=number(b.bundleSize)?.takeIf {it>BigDecimal.ONE} ?: return null
    return if(u=="bundle") "bundle (pack of "+plain(size)+" "+base+")" else null
}
internal fun ReturnRequestItemRow.recordedReturnLabel():String {
    val name=pickingIdentity?.takeIf{it.evidence=="order_time"}?.let{p->
        listOfNotNull(p.productName?.takeIf(String::isNotBlank),p.variantLabel?.takeIf{p.optionEvidence=="recorded_option" && it.isNotBlank()},p.recordedSku?.takeIf(String::isNotBlank)?.let{"SKU "+it}).joinToString(" · ").takeIf(String::isNotBlank)
    } ?: orderItemId?.takeIf(String::isNotBlank)?.let{"Order line "+it} ?: "Return item"
    return name+" · "+(plain(number(quantity)) ?: "quantity unknown")+" "+(basis(purchaseBasis) ?: "(original unit not recorded)")
}
internal data class RefundEvidence(val validProcessed:Int,val summary:String)
internal fun ReturnRequestRow.refundEvidence():RefundEvidence {
    if(sellerScoped) return RefundEvidence(0,"Buyer refund records are not supplied in this shipment view.")
    val entries=refunds.filter {it.status=="processed"}
    if(entries.isEmpty()) return RefundEvidence(0,if(status=="refunded") "Request marked refunded, but no processed refund record is available. Ask support to reconcile it." else "No processed refund is recorded.")
    val unique=entries.map{it.id?.takeIf(String::isNotBlank)}
    val amounts=entries.map{number(it.amount)?.takeIf{n->n.signum()>0 && n.stripTrailingZeros().scale()<=2}}
    if(unique.any {it==null} || unique.distinct().size!=unique.size || amounts.any{it==null}) return RefundEvidence(0,"Processed records exist, but an exact total could not be verified.")
    return RefundEvidence(entries.size,"Recorded processed refunds: ৳"+plain(amounts.filterNotNull().fold(BigDecimal.ZERO,BigDecimal::add))+" ("+entries.size+"). Bank arrival is not confirmed here.")
}
internal fun ReturnReceiptRow.measurements(items:List<ReturnRequestItemRow>):List<String>? {
    if(measurementEvidence!="recorded") return null
    val rows=lineMeasurements?.takeIf{it.isNotEmpty()} ?: return null
    if(rows.map{it.returnItemId}.distinct().size!=rows.size) return null
    return rows.map{row->
        val item=items.singleOrNull{!it.id.isNullOrBlank() && it.id==row.returnItemId && !it.orderItemId.isNullOrBlank() && it.orderItemId==row.orderItemId} ?: return null
        val got=number(row.receivedQuantity) ?: return null;val sell=number(row.resellableQuantity) ?: return null
        if(got>(number(item.quantity) ?: return null) || sell>got) return null
        // The signed-in read returned quantities per original order line, not a count
        // or transferable settlement value. Unknown original units remain unknown.
        val unit=basis(row.purchaseBasis) ?: "(original unit not recorded)"
        "Order line "+row.orderItemId+": received "+plain(got)+" "+unit+" · resellable "+plain(sell)+" "+unit
    }
}
