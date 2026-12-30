package com.zylod.wholesale.ui.orderdetail

import com.zylod.wholesale.data.api.OrderDetailOrder
import com.zylod.wholesale.data.api.OrderDetailPayment
import com.zylod.wholesale.data.api.normalizedQuantityInput
import java.math.BigDecimal

private fun validBdt(value:Double):BigDecimal? =
    value.takeIf {it.isFinite() && it>=0}?.let(BigDecimal::valueOf)?.stripTrailingZeros()?.takeIf {it.scale()<=2}

internal fun OrderDetailOrder.proofBalance():BigDecimal? {
    val goods=validBdt(totalAmount) ?: return null
    if(goods.signum()<=0 || paymentStatus !in setOf("unpaid","partial") ||
        subOrders.none { !it.status.isNullOrBlank() && it.status!="cancelled" }) return null
    var received=BigDecimal.ZERO
    for(p in payments.filter {it.status=="success"}) received+=validBdt(p.amount) ?: return null
    return (goods-received).takeIf {it.signum()>0}
}
internal fun OrderDetailOrder.codProofEligible()=payments.any {it.method=="cod" && it.status=="pending" && it.transactionId.isNullOrBlank()} &&
    subOrders.any {it.status=="delivered"} && subOrders.all {it.status in setOf("delivered","cancelled")}

internal fun proofAmount(raw:String,remaining:BigDecimal?):Double? {
    val normalized=normalizedQuantityInput(raw)
    if(remaining==null || normalized.length>36 || !Regex("(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)").matches(normalized)) return null
    val value=normalized.toBigDecimalOrNull()?.stripTrailingZeros()?.takeIf {it.signum()>0 && it.scale()<=2 && it<=remaining} ?: return null
    return value.toDouble().takeIf {it.isFinite() && BigDecimal.valueOf(it).compareTo(value)==0}
}
internal fun OrderDetailPayment.isSubmittedProof()=status=="pending" && !transactionId.isNullOrBlank()
internal fun OrderDetailOrder.matchProof(reference:String,amount:Double,method:String,id:String?=null)=
    payments.singleOrNull {it.transactionId==reference && it.method==method && it.amount==amount &&
        it.status in setOf("pending","success") && (id==null || id==it.id)}
