package com.zylod.wholesale.ui.orderdetail

import com.zylod.wholesale.data.api.OrderDetailApi
import com.zylod.wholesale.data.api.OrderDetailOrder
import com.zylod.wholesale.data.api.OrderReceivingRecord
import kotlinx.coroutines.CancellationException

internal enum class ReceivingMethod(val title:String,val method:String,val brand:String?) {
    BANK("Bank transfer","bank_transfer",null), BKASH("bKash","mobile_banking","bKash"), NAGAD("Nagad","mobile_banking","Nagad")
}
internal data class ReceivingView(val item:OrderReceivingRecord?=null,val error:String?=null)

internal fun recordedReceivingAccount(order:OrderDetailOrder, rail:ReceivingMethod, row:OrderReceivingRecord?):OrderReceivingRecord? =
    row?.takeIf {order.id.isNotBlank() && !order.orderNumber.isNullOrBlank() && it.orderId==order.id &&
        it.orderNumber==order.orderNumber && it.reference==order.orderNumber && it.method==rail.method && it.brand==rail.brand &&
        !it.receivingAccount.isNullOrBlank() && (if(rail==ReceivingMethod.BANK) !it.bankName.isNullOrBlank() else it.bankName==null)}

internal suspend fun readReceivingAccount(api:OrderDetailApi,order:OrderDetailOrder,rail:ReceivingMethod):ReceivingView {
    return try {
        val res=api.receivingAccount(order.id,rail.method,rail.brand)
        val row=recordedReceivingAccount(order,rail,res.body()?.takeIf{res.isSuccessful && it.success}?.data)
        if(row!=null) ReceivingView(item=row) else ReceivingView(error=when(res.code()){
            503 -> "No receiving account is available for "+rail.title+"."
            409 -> "This order does not currently accept transfer evidence. Refresh the order."
            401,403,404 -> "Receiving details are not available to this account for this order."
            else -> "Could not verify receiving details for the selected method. No account is shown."
        })
    } catch(c:CancellationException){throw c} catch(_:Exception){ReceivingView(error="Could not load these receiving details. Reconnect and retry.")}
}
