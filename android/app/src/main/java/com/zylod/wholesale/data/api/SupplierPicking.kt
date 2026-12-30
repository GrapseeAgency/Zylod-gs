package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable

@Serializable data class SellerPickingIdentity(val evidence: String?=null,val productName: String?=null,
    val variantLabel: String?=null,val optionEvidence: String?=null,val productSku: String?=null,val variantSku: String?=null,val recordedSku: String?=null)
@Serializable data class SellerQuantityGroup(val unit: String?=null,val baseUnit: String?=null,val bundleSize: Double?=Double.NaN,val quantity:String?=null,val lineCount:Int?=null)
@Serializable data class SellerQuantitySummary(val lineCount:Int,val unaggregatedLineCount:Int,val groups:List<SellerQuantityGroup> = emptyList())
@Serializable data class SupplierArchivePosition(val page:Int,val limit:Int,val total:Int,val totalPages:Int,val hasMore:Boolean,val nextCursor:String?=null)

@Serializable data class SellerPickProduct(val name:String?=null)
@Serializable data class SellerPickLine(val id:String,val quantity:Double?=null,val unitPrice:Double?=null,val totalPrice:Double?=null,
    val product:SellerPickProduct?=null,val pickingIdentity:SellerPickingIdentity?=null,val purchaseBasis:OrderDetailPurchaseBasis?=null)
@Serializable data class SellerPickShipment(val id:String,val status:String?=null,val subtotal:Double?=null,val items:List<SellerPickLine> = emptyList())
@Serializable data class SellerPickOrder(val id:String,val orderNumber:String?=null,val paymentStatus:String?=null,val subOrders:List<SellerPickShipment> = emptyList())
@Serializable data class SellerPickOrderEnvelope(val success:Boolean=false,val data:SellerPickOrder?=null)

