package com.zylod.wholesale.data.api

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.Query

interface NativeCompanionApi {
    @GET("api/products/{id}/frequently-bought")
    suspend fun related(@Path("id") id:String,@Query("view") view:String="worksheet"):Response<CompanionEnvelope>
}
@Serializable data class CompanionEnvelope(val success:Boolean=false,val data:CompanionData?=null)
@Serializable data class CompanionData(val anchor:CompanionIdentity?=null,val related:List<CompanionIdentity> = emptyList())
@Serializable data class CompanionIdentity(val id:String,val name:String,val reason:String?=null)
@Serializable data class CompanionAttempt(val key:String,val anchorId:String,val lines:List<PdpCartLine>,val owner:String="companion")

internal fun CompanionData.checkedIdentities(id:String):List<CompanionIdentity>? {
    val root=anchor?.takeIf{it.id==id && it.name.isNotBlank()} ?:return null
    if(related.size>4 || related.any{it.id.isBlank()||it.name.isBlank()||it.id==id} ||
        related.map{it.id}.distinct().size!=related.size)return null
    return listOf(root)+related
}

/** Multi-line receipt is only authoritative if every frozen line can be
 * matched one-to-one using the same existing exact cart receipt validator. */
internal fun PdpCartReply.checkedCompanionResults(attempt:CompanionAttempt):List<PdpCartResult>? {
    if(attempt.lines.isEmpty() || attempt.lines.size>50 || results.size!=attempt.lines.size)return null
    val returnedIds=results.filter{it.status!="rejected"}.mapNotNull{it.cartItemId}
    if(returnedIds.distinct().size!=returnedIds.size)return null
    val byLine=results.associateBy{it.productId to it.variantId}
    if(byLine.size!=results.size || attempt.lines.map{it.productId to it.variantId}.distinct().size!=attempt.lines.size)return null
    return attempt.lines.map{line->
        val row=byLine[line.productId to line.variantId] ?:return null
        copy(results=listOf(row)).checkedResult(PdpCartAttempt(attempt.key,line)) ?:return null
    }
}
