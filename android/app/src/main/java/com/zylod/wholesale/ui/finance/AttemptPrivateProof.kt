package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.ui.profile.OwnerReply
import com.zylod.wholesale.ui.wallet.walletMinor
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.*
import java.security.MessageDigest
import java.util.UUID

internal const val proofAudience="buyer_and_marketplace_payment_reviewers"
internal const val proofImageLimit=2*1024*1024
@Serializable internal data class ReviewedAttempt(val ownerId:String,val attemptId:String,val orderId:String,val status:String,
    val reference:String,val method:String,val amount:Double,val currency:String){
    fun valid()=ownerId.isNotBlank() && attemptId.isNotBlank() && orderId.isNotBlank() && status=="pending" &&
        reference.isNotBlank() && reference.length<=256 && method in setOf("mobile_banking","bank_transfer","cod") && currency=="BDT" && (walletMinor(amount)?:-1L)>0
}
@Serializable internal data class ProofImage(val contentType:String,val size:Int,val width:Int,val height:Int,val path:String){
    fun valid()=contentType=="image/jpeg" && size in 1..proofImageLimit && width in 1..1600 && height in 1..1600 && path.startsWith("/api/payments/attempts/")
}
@Serializable internal data class FiledProof(val id:String,val attemptId:String,val orderId:String,val reference:String,val method:String,val amount:Double,
    val currency:String,val note:String?,val image:ProofImage?,val filedAt:String,val audience:String,val source:String,
    val paymentStatusChanged:Boolean,val chargeInitiated:Boolean,val settlementConfirmed:Boolean){
    fun valid(attempt:String,order:String)=id.isNotBlank() && attemptId==attempt && orderId==order && reference.isNotBlank() && method in setOf("mobile_banking","bank_transfer","cod") &&
        currency=="BDT" && (walletMinor(amount)?:-1)>0 && !paymentStatusChanged && !chargeInitiated && !settlementConfirmed && audience==proofAudience &&
        source=="buyer_supplied_evidence" && filedAt.isNotBlank() && (note==null || note.length in 1..600) && (image==null || image.valid()) && (note!=null || image!=null)
}
@Serializable internal data class ProofView(val ownerId:String,val attemptId:String,val orderId:String,val orderNumber:String,val status:String,
    val reference:String?,val method:String,val amount:Double,val currency:String,val canFile:Boolean,val audience:String,val proof:FiledProof?){
    fun valid(owner:String,attempt:String,order:String)=ownerId==owner&&owner.isNotBlank()&&attemptId==attempt&&orderId==order&&orderNumber.isNotBlank()&&
        status.isNotBlank()&&method.isNotBlank()&&currency=="BDT"&&(walletMinor(amount)?:-1)>=0&&audience==proofAudience&&
        (proof==null||proof.valid(attempt,order))&&(!canFile||proof==null&&review()!=null)
    fun review()=reference?.let{ReviewedAttempt(ownerId,attemptId,orderId,status,it,method,amount,currency)}?.takeIf{canFile&&it.valid()}
}
internal class ProofDraft private constructor(val expected:ReviewedAttempt,private val note:String,private val jpeg:ByteArray?){
    private val fields=Json.encodeToString(ReviewedAttempt.serializer(),expected)
    fun binding():String {
        val hash=jpeg?.let{MessageDigest.getInstance("SHA-256").digest(it).joinToString("") { b->"%02x".format(b) }}.orEmpty()
        return listOf(fields,proofAudience,note,hash).joinToString(""){it.length.toString()+":"+it}
    }
    fun receiptTerms()=proofTerms(expected,note,jpeg!=null)
    fun body():MultipartBody=MultipartBody.Builder().setType(MultipartBody.FORM).apply{
        addFormDataPart("expected",fields);addFormDataPart("audienceConfirmed",proofAudience)
        if(note.isNotEmpty())addFormDataPart("note",note);if(jpeg!=null)addFormDataPart("file","proof.jpg",jpeg.toRequestBody("image/jpeg".toMediaType()))
    }.build()
    companion object{
        fun from(v:ProofView,note:String,jpeg:ByteArray?,affirmed:Boolean):ProofDraft?{
            val x=v.review()?:return null;val trimmed=note.trim()
            if(!affirmed || note.length>600 || trimmed.isEmpty()&&jpeg==null || jpeg!=null&&(jpeg.size !in 4..proofImageLimit ||
                jpeg[0]!=0xff.toByte()||jpeg[1]!=0xd8.toByte()||jpeg[2]!=0xff.toByte()))return null
            return ProofDraft(x,trimmed,jpeg?.copyOf())
        }
    }
}
/** The private note, image URI/bytes, raw remittance reference and original filename are never saved. */
private fun proofTerms(x:ReviewedAttempt,note:String,hasImage:Boolean)=listOf(Json.encodeToString(ReviewedAttempt.serializer(),x),note,hasImage.toString()).joinToString(""){it.length.toString()+":"+it}
@Serializable internal data class ProofKey(val owner:String,val attempt:String,val order:String,val key:String,val marker:String,val receiptMarker:String){
    fun valid()=owner.isNotBlank()&&attempt.isNotBlank()&&order.isNotBlank()&&Regex("[A-Za-z0-9_-]{16,100}").matches(key)&&Regex("[a-f0-9]{64}").matches(marker)&&Regex("[a-f0-9]{64}").matches(receiptMarker)
    fun accepts(d:ProofDraft,mark:(String,String,Boolean)->String?)=valid() && d.expected.ownerId==owner && d.expected.attemptId==attempt && d.expected.orderId==order && mark(key,d.binding(),false)==marker
    fun matches(r:FiledProof,mark:(String,String,Boolean)->String?):Boolean{
        if(!valid()||!r.valid(attempt,order))return false
        val x=ReviewedAttempt(owner,attempt,order,"pending",r.reference,r.method,r.amount,r.currency)
        return mark(key,proofTerms(x,r.note.orEmpty(),r.image!=null),false)==receiptMarker
    }
    companion object{fun freeze(d:ProofDraft,mark:(String,String,Boolean)->String?):ProofKey?{
        val k=UUID.randomUUID().toString();return ProofKey(d.expected.ownerId,d.expected.attemptId,d.expected.orderId,k,mark(k,d.binding(),true)?:return null,mark(k,d.receiptTerms(),true)?:return null).takeIf{it.valid()}
    }}
}
internal interface AttemptProofApi{
    @GET("api/payments/attempts/{id}/proof")suspend fun view(@Path("id")id:String,@Query("orderId")order:String):Response<OwnerReply<ProofView>>
    @GET("api/payments/attempts/{id}/proof")suspend fun original(@Path("id")id:String,@Query("orderId")order:String,@Header("Idempotency-Key")key:String):Response<OwnerReply<FiledProof>>
    @POST("api/payments/attempts/{id}/proof")suspend fun file(@Path("id")id:String,@Query("orderId")order:String,@Header("Idempotency-Key")key:String,@Body body:MultipartBody):Response<OwnerReply<FiledProof>>
    @Streaming @GET("api/payments/attempts/{id}/proof/image")suspend fun image(@Path("id")id:String,@Query("orderId")order:String):Response<ResponseBody>
}
