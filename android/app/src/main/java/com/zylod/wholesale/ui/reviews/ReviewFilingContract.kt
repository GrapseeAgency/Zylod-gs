package com.zylod.wholesale.ui.reviews

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.Serializable

private const val maxTitle=160
private const val maxComment=4000
internal const val reviewPhotoLimit=5
internal const val reviewPhotoMaxBytes=5*1024*1024
@Serializable internal data class BuyerReviewDraft(val stars:Int?=null,val title:String="",val comment:String="",
    val durability:String="",val photos:List<String> = emptyList()){
    fun issue():ReviewDraftIssue?=when{
        stars !in 1..5->ReviewDraftIssue.Stars
        title.isBlank() && comment.isBlank()->ReviewDraftIssue.Text
        title.length>maxTitle || comment.length>maxComment->ReviewDraftIssue.Length
        durability !in setOf("","low","medium","high")->ReviewDraftIssue.Durability
        photos.size>reviewPhotoLimit || photos.distinct().size!=photos.size || photos.any{!validPreparedReference(it)}->ReviewDraftIssue.Photos
        else->null
    }
    fun body(id:String):NativeReviewBody?=if(issue()==null && id.isNotBlank())NativeReviewBody(id,requireNotNull(stars),title.trim(),comment.trim(),durability,photos.toList()) else null
}
internal enum class ReviewDraftIssue{Stars,Text,Length,Durability,Photos}
@Serializable internal data class PendingPhotoRef(val key:String,val size:Int,val digest:String)
@Serializable internal data class SavedBuyerReview(val draft:BuyerReviewDraft=BuyerReviewDraft(),val pendingKey:String?=null,val pendingPhotos:List<PendingPhotoRef> = emptyList())
internal fun photoDigest(bytes:ByteArray)=java.security.MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}
internal fun samePreparedPhoto(ref:PendingPhotoRef,bytes:ByteArray)=ref.size==bytes.size&&ref.digest==photoDigest(bytes)
private val photoName=Regex("/uploads/review-media/r-[a-f0-9]{64}\\.jpg")
internal fun validPreparedReference(raw:String)=photoName.matches(raw)
internal fun acceptedReviewPhoto(origin:String,product:String,buyer:String,key:String,bytes:Int,receipt:ReviewPhotoReceipt?):String?{
    val ref=receipt?.url?:return null
    return ref.takeIf{bytes in 1..reviewPhotoMaxBytes && receipt.type=="image/jpeg" && receipt.size==bytes.toLong() &&
        receipt.uploadedBy==buyer && receipt.productId==product && receipt.uploadKey==key && validPreparedReference(ref) &&
        storedReviewImage(origin,ref)!=null}
}
internal fun checkedReviewReceipt(status:Int,response:NativeReviewReplyEnvelope?,sent:NativeReviewBody):NativeReviewRecord?{
    if(response?.success!=true || status !in setOf(200,201) || response.replayed!=(status==200) || sent.recoverOnly && status!=200)return null
    return response.data?.takeIf{!it.id.isNullOrBlank() && it.productId==sent.productId && it.rating==sent.rating &&
        it.title==sent.title && it.comment==sent.comment && it.durability==sent.durability && it.images==sent.images &&
        it.verifiedPurchase!=null && !it.createdAt.isNullOrBlank()}
}
internal fun checkedOwnRoot(id:String,r:NativeReviewRecord?)=r?.takeIf{it.productId==id&&!it.id.isNullOrBlank()&&it.rating in 1..5&&it.verifiedPurchase!=null&&!it.createdAt.isNullOrBlank()}
internal fun maySendNewReview(pending:String?,confirmed:Boolean,draft:BuyerReviewDraft)=pending==null&&confirmed&&draft.issue()==null
