package com.zylod.wholesale.ui.checkout

/** The durable order is unknown until the issuer returns its original receipt.
 * No lookup result, including NOT_RECORDED, grants permission for a new write. */
enum class CheckoutReceiptCheck { NOT_RECORDED, MISMATCH, INVALID, UNAVAILABLE }

internal fun receiptReadFailure(status:Int, code:String?):CheckoutReceiptCheck=when {
    status==404 && code=="CHECKOUT_RECEIPT_NOT_FOUND" -> CheckoutReceiptCheck.NOT_RECORDED
    status==409 -> CheckoutReceiptCheck.MISMATCH
    status==400 -> CheckoutReceiptCheck.INVALID
    else -> CheckoutReceiptCheck.UNAVAILABLE
}
internal fun originalReceiptMatches(orderId:String?, orderNumber:String?, amount:Double?, shipping:Double?,
    actualMethod:String?, expectedMethod:String):Boolean=
    !orderId.isNullOrBlank() && !orderNumber.isNullOrBlank() &&
    amount!=null && amount.isFinite() && amount>=0 &&
    shipping!=null && shipping.isFinite() && shipping>=0 && actualMethod==expectedMethod &&
    expectedMethod in setOf("wallet","cod","bank_transfer","mobile_banking")

internal enum class ReceiptPaymentEvidence { WALLET_SETTLED, COD_UNPAID, MANUAL_PENDING, UNKNOWN }
internal fun receiptPaymentEvidence(status:String?,method:String?,walletId:String?,manualId:String?):ReceiptPaymentEvidence=when{
    method=="wallet" && status=="paid" && !walletId.isNullOrBlank() && manualId==null -> ReceiptPaymentEvidence.WALLET_SETTLED
    method=="cod" && status=="unpaid" && walletId==null -> ReceiptPaymentEvidence.COD_UNPAID
    method in setOf("bank_transfer","mobile_banking") && status=="unpaid" && walletId==null && !manualId.isNullOrBlank() -> ReceiptPaymentEvidence.MANUAL_PENDING
    else -> ReceiptPaymentEvidence.UNKNOWN
}
