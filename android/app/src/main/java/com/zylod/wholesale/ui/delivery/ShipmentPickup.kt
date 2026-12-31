package com.zylod.wholesale.ui.delivery

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.*

@Serializable internal data class PickupSeller(val id:String,val companyName:String)
@Serializable internal data class PickupCoordinates(val latitude:Double,val longitude:Double)
@Serializable internal data class PickupShift(val day:Int,val opensAt:String,val closesAt:String)
@Serializable internal data class PickupHours(val timeZone:String,val weekly:List<PickupShift>,val source:String)
@Serializable internal data class PickupCapacity(val declaredDailyVisits:Int,val source:String,val isLiveAvailability:Boolean)
@Serializable internal data class CollectionPoint(val id:String,val revision:Int,val name:String,val district:String,val city:String,val publicAddress:String,
 val coordinates:PickupCoordinates?,val openingHours:PickupHours?,val capacity:PickupCapacity?,val supplier:PickupSeller,val source:String,
 val locationIndependentlyVerified:Boolean,val reservationAvailable:Boolean,val stockDisclosed:Boolean){
 fun valid()=listOf(id,name,district,city,publicAddress,supplier.id,supplier.companyName).all{it.isNotBlank()}&&revision>0&&
    source=="supplier_published_collection_point"&&!locationIndependentlyVerified&&!reservationAvailable&&!stockDisclosed&&
    (coordinates==null||coordinates.latitude in -90.0..90.0&&coordinates.longitude in -180.0..180.0)&&
    (capacity==null||capacity.source=="supplier_declaration"&&!capacity.isLiveAvailability&&capacity.declaredDailyVisits>=0)&&
    (openingHours==null||openingHours.timeZone=="Asia/Dhaka"&&openingHours.source=="supplier_declaration"&&openingHours.weekly.isNotEmpty()&&openingHours.weekly.all{it.day in 1..7&&it.opensAt.matches(Regex("(?:[01][0-9]|2[0-3]):[0-5][0-9]"))&&it.closesAt.matches(Regex("(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)"))&&it.opensAt<it.closesAt})
}
@Serializable internal data class PickupDirectory(val enabled:Boolean,val items:List<CollectionPoint>,val nextCursor:String?,val source:String,val reservationAvailable:Boolean){
 fun valid(cursor:String?)=source=="explicit_supplier_publication"&&!reservationAvailable&&items.all{it.valid()}&&items.distinctBy{it.id}.size==items.size&&
    (enabled||items.isEmpty()&&nextCursor==null)&&(nextCursor==null||nextCursor.isNotBlank()&&nextCursor!=cursor)
}
@Serializable internal data class PickupOffer(val offerId:String,val offerRevision:Int,val pointId:String,val pointRevision:Int,val point:CollectionPoint,val source:String,
 val reservationCreated:Boolean,val stockReserved:Boolean,val appointmentBooked:Boolean,val freightChanged:Boolean,val deliveryMethodChanged:Boolean,val readyForCollection:Boolean){
 fun valid()=source=="supplier_offered_for_this_shipment"&&offerId.isNotBlank()&&offerRevision>0&&point.valid()&&point.id==pointId&&point.revision==pointRevision&&
    !reservationCreated&&!stockReserved&&!appointmentBooked&&!freightChanged&&!deliveryMethodChanged&&!readyForCollection
 fun terms(s:String,prev:String?)=PickupSelection("select",s,pointId,pointRevision,offerId,offerRevision,prev)
}
@Serializable internal data class PickupSelection(val action:String,val subOrderId:String,val pointId:String,val pointRevision:Int,val offerId:String,val offerRevision:Int,val previousSelectionId:String?)
@Serializable internal data class PickupFiling(val id:String,val orderId:String,val subOrderId:String,val offerId:String,val offerRevision:Int,val pointId:String,val pointRevision:Int,
 val point:CollectionPoint,val replacesSelectionId:String?,val filedAt:String,val source:String,val reservationCreated:Boolean,val stockReserved:Boolean,val appointmentBooked:Boolean,
 val freightChanged:Boolean,val deliveryMethodChanged:Boolean,val readyForCollection:Boolean){
 fun valid(r:ShipmentRoute)=id.isNotBlank()&&r.order==orderId&&r.shipment==subOrderId&&offerId.isNotBlank()&&offerRevision>0&&point.valid()&&point.id==pointId&&point.revision==pointRevision&&
    whenMs(filedAt)!=null&&source=="buyer_pickup_preference"&&!reservationCreated&&!stockReserved&&!appointmentBooked&&!freightChanged&&!deliveryMethodChanged&&!readyForCollection
 fun matches(r:ShipmentRoute,v:PickupSelection)=valid(r)&&v.subOrderId==subOrderId&&v.action=="select"&&v.offerId==offerId&&v.offerRevision==offerRevision&&v.pointId==pointId&&v.pointRevision==pointRevision&&v.previousSelectionId==replacesSelectionId
}
@Serializable internal data class PickupCapability(val canSelect:Boolean,val reason:String)
@Serializable internal data class PickupOffers(val orderId:String,val subOrderId:String,val shipmentStatus:String,val viewerRole:String,val capabilities:PickupCapability,
 val offers:List<PickupOffer>,val currentSelection:PickupFiling?,val currentSelectionEligibility:String?,val nextCursor:String?,val reservationCreated:Boolean,
 val stockReserved:Boolean,val appointmentBooked:Boolean,val freightChanged:Boolean,val deliveryMethodChanged:Boolean,val readyForCollection:Boolean){
 fun valid(r:ShipmentRoute,c:String?)=orderId==r.order&&subOrderId==r.shipment&&viewerRole=="buyer"&&offers.all{it.valid()}&&offers.distinctBy{it.offerId}.size==offers.size&&
    (currentSelection==null||currentSelection.valid(r))&& !reservationCreated&&!stockReserved&&!appointmentBooked&&!freightChanged&&!deliveryMethodChanged&&!readyForCollection&&
    (nextCursor==null||nextCursor.isNotBlank()&&nextCursor!=c)&&(!capabilities.canSelect||capabilities.reason=="eligible"&&shipmentStatus in setOf("confirmed","packed"))
}
@Serializable internal data class PickupFilings(val orderId:String,val subOrderId:String,val items:List<PickupFiling>,val nextCursor:String?)
@Serializable internal data class PickupReply<T>(val success:Boolean,val data:T)
internal interface PickupApi{
 @GET("api/pickup-points") suspend fun directory(@Query("q")q:String?,@Query("district")district:String?,@Query("cursor")c:String?,@Query("limit")limit:Int=15,@Query("supplierId")supplier:String?=null):Response<PickupReply<PickupDirectory>>
 @GET("api/orders/{o}/pickup-points") suspend fun offers(@Path("o")o:String,@Query("subOrderId")s:String,@Query("cursor")c:String?,@Query("limit")limit:Int=15):Response<PickupReply<PickupOffers>>
 @GET("api/orders/{o}/pickup-points") suspend fun history(@Path("o")o:String,@Query("subOrderId")s:String,@Query("view")view:String="history",@Query("cursor")c:String?=null,@Query("limit")limit:Int=15):Response<PickupReply<PickupFilings>>
 @GET("api/orders/{o}/pickup-points") suspend fun original(@Path("o")o:String,@Query("subOrderId")s:String,@Header("Idempotency-Key")k:String):Response<PickupReply<PickupFiling>>
 @POST("api/orders/{o}/pickup-points") suspend fun file(@Path("o")o:String,@Header("Idempotency-Key")k:String,@Body v:PickupSelection):Response<PickupReply<PickupFiling>>
}
private val pickupJson=Json{ignoreUnknownKeys=true;encodeDefaults=true}
internal fun pickupWire(base:String,token:String?=null,permitted:()->Boolean={true}):Retrofit{
 val builder=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
 if(token!=null)builder.addInterceptor{ch->check(permitted());ch.proceed(ch.request().newBuilder().header("Authorization","Bearer "+token).build())}
 return Retrofit.Builder().baseUrl(base.trimEnd('/')+"/").client(builder.build()).addConverterFactory(pickupJson.asConverterFactory("application/json".toMediaType())).build()
}
