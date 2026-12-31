package com.zylod.wholesale.ui.profile

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.POST

@Serializable internal data class OwnerBuyer(val fullName:String?=null,val businessName:String?=null,val businessType:String?=null)
@Serializable internal data class OwnerSupplier(val id:String,val companyName:String?,val verificationStatus:String?,val tradeLicenseNumber:String?=null)
@Serializable internal data class ProfileStats(val totalOrders:Int,val totalReviews:Int,val totalQuoteRequests:Int)
@Serializable internal data class OwnerProfile(val id:String,val userType:String,val email:String?,val phone:String?,val avatarUrl:String?,
 val isEmailVerified:Boolean,val isPhoneVerified:Boolean,val accountStatus:String?,val isProfileComplete:Boolean?,val profileCompletionPct:Int?,
 val buyerProfile:OwnerBuyer?,val supplierProfile:OwnerSupplier?,val stats:ProfileStats,val profileCompletionScope:String?=null){
 fun valid()=id.isNotBlank()&&userType.isNotBlank()&&(profileCompletionPct==null||profileCompletionPct in 0..100)&&stats.totalOrders>=0&&stats.totalReviews>=0&&stats.totalQuoteRequests>=0
 fun displayName()=when(userType){"buyer"->buyerProfile?.fullName;"supplier"->supplierProfile?.companyName;else->null}?.takeIf(String::isNotBlank)
 fun quickPages()=when(userType){
     "buyer"->listOf("buyer-orders","address-book","my-wallet","wishlist")
     "supplier"->listOf("seller-dashboard","business-profile","my-wallet")
     "admin"->listOf("admin-dashboard")
     else->emptyList()
 }
 fun emailVerified()=!email.isNullOrBlank()&&isEmailVerified
 fun phoneVerified()=!phone.isNullOrBlank()&&isPhoneVerified
}
@Serializable internal data class OwnerSession(val expiresAt:String?,val expiresInMs:Long?)
@Serializable internal data class OwnerReply<T>(val success:Boolean,val data:T)
@Serializable internal data class SessionClosed(val success:Boolean)
internal interface CurrentProfileApi{
 @GET("api/profile/me")suspend fun profile():Response<OwnerReply<OwnerProfile>>
 @GET("api/auth/session-info")suspend fun session():Response<OwnerReply<OwnerSession>>
 @POST("api/auth/logout")suspend fun logout():Response<SessionClosed>
}

internal fun publicOwnerAvatar(raw:String?,origin:String?):String?=runCatching{
 val root=java.net.URI(origin?.trimEnd('/')?.plus("/")?:return null);val v=root.resolve(raw?.trim()?.takeIf(String::isNotBlank)?:return null).normalize()
 fun port(x:java.net.URI)=if(x.port>=0)x.port else if(x.scheme=="https")443 else 80
 if(root.host==null||v.host==null||root.scheme !in setOf("http","https")||v.scheme!=root.scheme||!root.host.equals(v.host,true)||port(v)!=port(root)||v.rawUserInfo!=null||v.rawFragment!=null||v.rawQuery!=null||
   !Regex("/api/public/avatars/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}").matches(v.rawPath?:""))return null
 v.toASCIIString()
}.getOrNull()
