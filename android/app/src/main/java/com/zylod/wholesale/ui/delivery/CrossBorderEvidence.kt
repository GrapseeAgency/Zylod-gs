package com.zylod.wholesale.ui.delivery

/** The checkout schema has no integrated customs declaration or carrier-consignment payload.
 * These fields are native marketplace records only, even if a free-text note says "cleared". */
internal enum class BorderPage{ TRADE,CUSTOMS,FREIGHT }
internal data class InternalShipmentContext(val orderNumber:String,val shipmentId:String,val supplier:String?,val domesticReference:String?,val lastMarketplaceEvent:ShipmentScan?)
internal fun marketShipmentContext(order:ShipmentReadOrder,buyer:String,r:ShipmentRoute):InternalShipmentContext?{
 if(!order.belongs(r.order,buyer))return null
 val leg=if(r.shipment==null)order.subOrders.singleOrNull()else order.subOrders.singleOrNull{it.id==r.shipment}
 return leg?.let{InternalShipmentContext(order.orderNumber,it.id,it.supplier?.companyName?.takeIf(String::isNotBlank),it.trackingNumber?.takeIf(String::isNotBlank),it.scans().firstOrNull())}
}
