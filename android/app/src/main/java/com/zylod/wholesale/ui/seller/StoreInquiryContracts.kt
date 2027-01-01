package com.zylod.wholesale.ui.seller

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
import java.util.UUID

internal val shopQuestionTypes=listOf("pre_order","custom_request","complaint")
@Serializable internal data class NamedQuestion(val supplierId:String,val queryType:String,val subject:String,val message:String){
 fun valid()=storeId(supplierId)&&supplierId.length<=64&&queryType in shopQuestionTypes&&subject==subject.trim()&&subject.length in 3..160&&message==message.trim()&&message.length in 5..2000
}
@Serializable internal data class PrivateQuestionChange(val id:String,val status:String)
@Serializable internal data class QuestionOriginal(val ownerId:String,val supplierProfileId:String,val inquiryId:String,val filedAt:String,val source:String)
@Serializable internal data class OriginalQuestionKey(val buyer:String,val shop:String,val key:String){
 fun valid()=storeId(buyer)&&storeId(shop)&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))
 fun matches(r:QuestionOriginal)=valid()&&r.ownerId==buyer&&r.supplierProfileId==shop&&storeId(r.inquiryId)&&r.filedAt.isNotBlank()&&r.source in setOf("immutable_filing","retained_legacy_inquiry")
 companion object{fun create(buyer:String,shop:String)=OriginalQuestionKey(buyer,shop,UUID.randomUUID().toString())}
}
internal interface StoreInquiryApi{
 @POST("api/queries") suspend fun file(@Header("Idempotency-Key")key:String,@Body question:NamedQuestion):Response<OwnerReply<PrivateQuestionChange>>
 @GET("api/queries/receipt") suspend fun original(@Header("Idempotency-Key")key:String,@Query("supplierId")shop:String):Response<OwnerReply<QuestionOriginal>>
}
