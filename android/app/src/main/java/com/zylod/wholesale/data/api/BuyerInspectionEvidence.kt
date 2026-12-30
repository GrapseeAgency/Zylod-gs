package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Query

/** Owned inspection records; a completed report is not a passed inspection. */
interface BuyerInspectionEvidenceApi {
    @GET("api/inspections") suspend fun list(@Query("orderId") orderId:String,@Query("inspectionId") inspectionId:String?=null,
        @Query("limit") limit:Int=20,@Query("cursor") cursor:String?=null):Response<BuyerInspectionEnvelope>
}
@Serializable data class BuyerInspectionEnvelope(val success:Boolean=false,val data:BuyerInspectionRows?=null,val pagination:SupplierArchivePosition?=null)
@Serializable data class BuyerInspectionRows(val inspections:List<BuyerInspectionRow> = emptyList())
@Serializable data class BuyerInspectionRow(val id:String,val orderId:String,val orderNumber:String?=null,val inspectorType:String?=null,
    val status:String?=null,val createdAt:String?=null,val scheduledAt:String?=null,val completedAt:String?=null,val reportUrl:String?=null,
    val requestNote:String?=null,val scheduleNote:String?=null,val completionNote:String?=null,val failureReason:String?=null)

internal fun BuyerInspectionRow.facts():List<String> = buildList {
    add("Inspection: "+id)
    add(when(inspectorType){"self"->"Requested inspection: self QC";"third_party"->"Requested inspection: third party";else->"Inspection type not recorded"})
    add(when(status){"pending"->"Request recorded · not scheduled";"scheduled"->"Inspection scheduled";"completed"->"Inspection completed · no pass verdict implied";"failed"->"Inspection recorded as failed";else->"Inspection status not verified"})
    requestNote?.takeIf(String::isNotBlank)?.let {add("Buyer note: "+it)}
    if(status in setOf("scheduled","completed","failed")){
        scheduledAt?.takeIf(String::isNotBlank)?.let {add("Scheduled time (as recorded): "+it)}
        scheduleNote?.takeIf(String::isNotBlank)?.let {add("Scheduling note: "+it)}
    }
    if(status in setOf("completed","failed")) completedAt?.takeIf(String::isNotBlank)?.let {add("Recorded completion time: "+it)}
    if(status=="completed"){
        completionNote?.takeIf(String::isNotBlank)?.let {add("Completion note: "+it)}
        add(if(safeReport()==null) "No usable report location recorded" else "Report location recorded · contents and outcome not independently verified")
    }
    if(status=="failed") add(failureReason?.takeIf(String::isNotBlank)?.let {"Recorded finding: "+it} ?: "Failure reason not recorded")
}
internal fun BuyerInspectionRow.safeReport():String? {
    if(status!="completed")return null
    return reportUrl?.takeIf {value->
        runCatching {java.net.URI(value)}.getOrNull()?.let {uri->
            uri.scheme?.lowercase() in setOf("http","https") && !uri.host.isNullOrBlank() && uri.rawUserInfo==null
        }==true
    }
}
