package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.Query

/** Read-only archive and printable order record; neither endpoint issues VAT
 * documents, collects money, or changes a supplier settlement. */
interface CommercialStatementReads {
    @GET("api/invoices")
    suspend fun statementArchive(@Query("status") status:String="all", @Query("scope") scope:String?=null,
        @Query("limit") limit:Int=20, @Query("cursor") cursor:String?=null, @Query("before") before:String?=null,
        @Query("period") period:String?=null,@Query("view") view:String="summary",@Query("sort") sort:String="order_date",
        @Query("from") from:String?=null,@Query("to") to:String?=null,@Query("orderNumber") orderNumber:String?=null):Response<CommercialArchive>
    @GET("api/orders/{id}/receipt")
    suspend fun commercialReceipt(@Path("id") id:String, @Query("scope") scope:String?=null):Response<CommercialDocumentResponse>
    @GET("api/orders/{id}/invoice")
    suspend fun commercialStatement(@Path("id") id:String, @Query("scope") scope:String?=null):Response<CommercialDocumentResponse>
}
@Serializable data class CommercialPosition(val hasMore:Boolean=false,val nextCursor:String?=null,val nextBefore:String?=null,val totalMatching:Int?=null)
@Serializable data class CommercialSummary(val id:String="",val invoiceNumber:String="",val orderNumber:String="",
    val documentType:String="",val date:String?=null,val grandTotal:Double?=null,val paymentStatus:String?=null)
@Serializable data class CommercialArchive(val success:Boolean=false,val data:List<CommercialSummary>?=null,val meta:CommercialPosition?=null)
@Serializable data class CommercialDocumentResponse(val success:Boolean=false,val data:CommercialDocument?=null)
@Serializable data class CommercialIdentity(val productName:String?=null,val variantLabel:String?=null,val variantSku:String?=null,val productSku:String?=null,val recordedSku:String?=null)
@Serializable data class CommercialBasis(val unit:String="",val baseUnit:String="",val bundleSize:Double?=null)
@Serializable data class CommercialLine(val id:String="",val name:String?=null,val productName:String?=null,val quantity:Double?=null,
    val unitPrice:Double?=null,val total:Double?=null,val originalItem:CommercialIdentity?=null,val originalBasis:CommercialBasis?=null)
@Serializable data class CommercialFreight(val includedAmount:Double?=null,val separateShipments:Int=0,val quotedShipments:Int=0)
@Serializable data class ReceiptAddress(val address:String?=null,val city:String?=null,val district:String?=null,val country:String?=null,val businessName:String?=null)
@Serializable data class CommercialDocument(val id:String="",val invoiceNumber:String="",val orderNumber:String="",val documentType:String="",
    val currency:String="",val date:String?=null,val items:List<CommercialLine> = emptyList(),val subtotal:Double?=null,val shipping:Double?=null,
    val grandTotal:Double?=null,val paymentStatus:String?=null,val discount:Double?=null,val otherCharge:Double?=null,val lineRoundingAdjustment:Double?=null,
    val verifiedReceived:Double?=null,val verifiedRefunded:Double?=null,val balanceDue:Double?=null,val refundEvidenceStatus:String?=null,
    val heldSupplierProceeds:Double?=null,val releasedSupplierProceeds:Double?=null,val refundedSupplierProceeds:Double?=null,
    val freightEvidence:CommercialFreight?=null,val paymentMethod:String?=null,val shippingAddress:ReceiptAddress?=null,val issuedPdfStatus:String?=null) {
    fun matches(reference:String,supplier:Boolean):Boolean = reference.isNotBlank() && (id==reference || orderNumber==reference) &&
        currency=="BDT" && documentType==(if(supplier)"supplier_order_statement" else "order_statement")
}
