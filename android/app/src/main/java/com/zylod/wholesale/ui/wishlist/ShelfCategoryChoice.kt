package com.zylod.wholesale.ui.wishlist

import com.zylod.wholesale.ui.profile.OwnerReply
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*
import java.util.UUID

@Serializable internal data class NoticeChoice(val ownerId:String,val itemId:String,val categoryId:String,val expectedEnabled:Boolean,val revision:Int,val value:Boolean){
 fun valid()=listOf(ownerId,itemId,categoryId).all{it.isNotBlank()&&it.length<=190}&&revision in 0 until Int.MAX_VALUE&&value!=expectedEnabled
}
@Serializable internal data class FrozenNotice(val request:NoticeChoice,val key:String){
 fun valid()=request.valid()&&key.matches(Regex("[A-Za-z0-9_-]{16,100}"))
 fun matches(r:NoticeOriginal)=valid()&&request==r.choice() && r.newRevision==request.revision+1&&r.source=="buyer_category_notice_choice"&&r.filedAt.isNotBlank()&&!r.notificationSent&&!r.providerEnrolled
 companion object{fun review(d:SavedShelfDetail):FrozenNotice?{
    val row=d.row;val c=row.category?:return null;val old=row.notifyOnNew?:return null;val rev=row.notifyRevision?:return null
    if(!d.valid(d.ownerId,"categories",row.id)||!c.active&&!old)return null
    return FrozenNotice(NoticeChoice(d.ownerId,row.id,c.id,old,rev,!old),UUID.randomUUID().toString()).takeIf{it.valid()}
 }}
}
@Serializable internal data class NoticeOriginal(val ownerId:String,val itemId:String,val categoryId:String,val expectedEnabled:Boolean,val revision:Int,val value:Boolean,
 val newRevision:Int,val filedAt:String,val source:String,val notificationSent:Boolean,val providerEnrolled:Boolean){
 fun choice()=NoticeChoice(ownerId,itemId,categoryId,expectedEnabled,revision,value)
}
internal interface ShelfNoticeApi{
 @POST("api/buyer/saved-register/category-notifications")suspend fun notice(@Header("Idempotency-Key")key:String,@Body request:NoticeChoice):Response<OwnerReply<NoticeOriginal>>
 @GET("api/buyer/saved-register/category-notifications")suspend fun noticeOriginal(@Query("itemId")id:String,@Header("Idempotency-Key")key:String):Response<OwnerReply<NoticeOriginal>>
}
