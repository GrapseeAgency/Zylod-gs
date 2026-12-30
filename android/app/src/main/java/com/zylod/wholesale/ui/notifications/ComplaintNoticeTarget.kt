package com.zylod.wholesale.ui.notifications

import java.net.URLEncoder
private fun escapeNoticeId(id:String)=URLEncoder.encode(id,"UTF-8").replace("+","%20")
internal fun buyerComplaintLink(role:String?, id:String):Pair<String,String>? =
    if(role=="buyer" && id.isNotBlank()) "dispute-detail" to ("complaintId="+escapeNoticeId(id)) else null

/** A supplier notice is about their own shipment, not the buyer's filing or photos. */
internal fun supplierComplaintLink(role:String?,order:String,shipment:String,recordedOrder:String?,visibleShipments:List<String>):Pair<String,String>? =
    if(role=="supplier" && order.isNotBlank() && shipment.isNotBlank() && order==recordedOrder && visibleShipments.count {it==shipment}==1)
        "seller-order-detail" to ("orderId="+escapeNoticeId(order)+"&subOrderId="+escapeNoticeId(shipment)) else null
