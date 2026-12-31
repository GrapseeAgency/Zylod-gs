package com.zylod.wholesale.ui.delivery
import java.time.*
import java.time.format.*
import java.util.Locale
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*

internal val attemptReasons=setOf("receiving_site_closed","recipient_unavailable","site_access_unavailable","address_not_located","other_unspecified")
internal val dhakaInput=DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm",Locale.ROOT).withResolverStyle(ResolverStyle.STRICT)
internal fun dhakaInstant(input:String):String?{val latin=input.trim().map{if(it in '০'..'৯')'0'+(it-'০')else it}.joinToString("")
 return runCatching{LocalDateTime.parse(latin,dhakaInput).atZone(ZoneId.of("Asia/Dhaka")).toInstant().toString()}.getOrNull()}
@Serializable internal data class AttemptCaps(val canFile:Boolean,val reason:String)
@Serializable internal data class MissedAttempt(val id:String,val orderId:String,val subOrderId:String,val assignmentId:String,val reason:String,val attemptedAt:String,val filedAt:String,val source:String,val carrierVerified:Boolean,val buyerAcknowledged:Boolean,val feeAssessed:Boolean,val rescheduled:Boolean)
@Serializable internal data class AttemptsIndex(val orderId:String,val subOrderId:String,val shipmentStatus:String,val viewerRole:String,val assignmentId:String?,val capabilities:AttemptCaps,val reasonCodes:List<String>,val attempts:List<MissedAttempt>,val nextCursor:String?)
@Serializable internal data class ReportAttempt(val subOrderId:String,val expectedAssignmentId:String,val reason:String,val attemptedAt:String)
@Serializable internal data class WindowCaps(val canOffer:Boolean,val canBook:Boolean,val reason:String)
@Serializable internal data class SlotRecord(val kind:String,val id:String,val orderId:String,val subOrderId:String,val assignmentId:String,val startsAt:String,val endsAt:String,val source:String,
 val feeQuote:JsonElement?,val collectionAuthorized:Boolean,val offeredAt:String?=null,val offeredRevision:Int?=null,val revision:Int?=null,val available:Boolean?=null,
 val filedAt:String?=null,val confirmation:String?=null,val externalCarrierConfirmed:Boolean?=null,val deliveryGuaranteed:Boolean?=null,val offerId:String?=null,val offerRevision:Int?=null,val replacesBookingId:String?=null)
@Serializable internal data class SlotIndex(val orderId:String,val subOrderId:String,val viewerRole:String,val shipmentStatus:String,val assignmentId:String?,val currentBooking:SlotRecord?,val currentBookingStatus:String?,val capabilities:WindowCaps,val offers:List<SlotRecord>,val nextCursor:String?)
@Serializable internal data class SlotHistory(val orderId:String,val subOrderId:String,val items:List<SlotRecord>,val nextCursor:String?)
@Serializable internal data class DispatchEnvelope<T>(val success:Boolean,val data:T)
internal interface ArrangementApi{
 @GET("api/delivery/orders/{order}/attempts")suspend fun attempts(@Path("order")o:String,@Query("subOrderId")s:String,@Query("cursor")cursor:String?=null):Response<DispatchEnvelope<AttemptsIndex>>
 @GET("api/delivery/orders/{order}/attempts")suspend fun priorAttempt(@Path("order")o:String,@Query("subOrderId")s:String,@Header("Idempotency-Key")k:String):Response<DispatchEnvelope<MissedAttempt>>
 @POST("api/delivery/orders/{order}/attempts")suspend fun fileAttempt(@Path("order")o:String,@Header("Idempotency-Key")k:String,@Body cmd:ReportAttempt):Response<DispatchEnvelope<MissedAttempt>>
 @GET("api/delivery/orders/{order}/windows")suspend fun windows(@Path("order")o:String,@Query("subOrderId")s:String,@Query("cursor")cursor:String?=null):Response<DispatchEnvelope<SlotIndex>>
 @GET("api/delivery/orders/{order}/windows")suspend fun history(@Path("order")o:String,@Query("subOrderId")s:String,@Query("view")v:String="bookings",@Query("cursor")cursor:String?=null):Response<DispatchEnvelope<SlotHistory>>
 @GET("api/delivery/orders/{order}/windows")suspend fun priorSlot(@Path("order")o:String,@Query("subOrderId")s:String,@Header("Idempotency-Key")k:String):Response<DispatchEnvelope<SlotRecord>>
 @POST("api/delivery/orders/{order}/windows")suspend fun fileSlot(@Path("order")o:String,@Header("Idempotency-Key")k:String,@Body cmd:JsonObject):Response<DispatchEnvelope<SlotRecord>>
}
internal fun MissedAttempt.checked(r:ShipmentRoute)=id.isNotBlank()&&orderId==r.order&&subOrderId==r.shipment&&assignmentId.isNotBlank()&&reason in attemptReasons&&
 whenMs(attemptedAt)!=null&&whenMs(filedAt)!=null&&whenMs(attemptedAt)!!<=whenMs(filedAt)!!&&source=="assigned_driver_report"&&!carrierVerified&&!buyerAcknowledged&&!feeAssessed&&!rescheduled
private fun cursorOK(v:String?)=v==null||v.length in 1..1600
internal fun AttemptsIndex.checked(r:ShipmentRoute,role:String)=orderId==r.order&&subOrderId==r.shipment&&viewerRole==role&&role in setOf("buyer","driver")&&cursorOK(nextCursor)&&
 capabilities.canFile==(capabilities.reason=="eligible")&&(!capabilities.canFile||role=="driver"&&shipmentStatus=="shipped"&&!assignmentId.isNullOrBlank())&&reasonCodes.distinct().size==reasonCodes.size&&reasonCodes.all{it in attemptReasons}&&attempts.distinctBy{it.id}.size==attempts.size&&attempts.all{it.checked(r)}
internal fun AttemptsIndex.command(r:ShipmentRoute,why:String,localTime:String,now:Long):ReportAttempt?{
 val at=dhakaInstant(localTime)?:return null;val a=assignmentId?:return null
 return if(checked(r,"driver")&&capabilities.canFile&&why in reasonCodes&&whenMs(at)!!<=now)ReportAttempt(subOrderId,a,why,at)else null
}
internal fun SlotRecord.checked(r:ShipmentRoute):Boolean{
 if(id.isBlank()||orderId!=r.order||subOrderId!=r.shipment||assignmentId.isBlank()||feeQuote!=null&&feeQuote!=JsonNull||collectionAuthorized)return false
 val from=whenMs(startsAt)?:return false;val to=whenMs(endsAt)?:return false;if(to<=from)return false
 return when(kind){
  "offer"->source=="assigned_driver_offer"&&offeredRevision==1&&whenMs(offeredAt)!=null&&confirmation==null&&filedAt==null
  "booking"->source=="buyer_accepted_driver_window"&&confirmation=="recorded_with_assigned_driver"&&externalCarrierConfirmed==false&&deliveryGuaranteed==false&&
       whenMs(filedAt)!=null&&!offerId.isNullOrBlank()&&(offerRevision?:0)>0
  else->false}
}
internal fun SlotIndex.checked(r:ShipmentRoute,role:String)=orderId==r.order&&subOrderId==r.shipment&&viewerRole==role&&role in setOf("buyer","driver")&&cursorOK(nextCursor)&&
 capabilities.canBook==(role=="buyer"&&capabilities.reason=="eligible")&&capabilities.canOffer==(role=="driver"&&capabilities.reason=="eligible")&&
 (!capabilities.canBook&&!capabilities.canOffer||shipmentStatus=="shipped"&&!assignmentId.isNullOrBlank())&&
 (currentBooking==null&&currentBookingStatus==null||currentBooking!=null&&currentBooking.kind=="booking"&&currentBooking.checked(r)&&currentBooking.assignmentId==assignmentId&&currentBookingStatus in setOf("upcoming","window_in_progress","window_elapsed"))&&
 offers.distinctBy{it.id}.size==offers.size&&offers.all{it.checked(r)&&it.kind=="offer"&&it.assignmentId==assignmentId&&(it.revision?:0)>0&&it.available!=null}
internal fun SlotIndex.offer(r:ShipmentRoute,start:String,end:String,now:Long):JsonObject?{val a=assignmentId?:return null;val from=dhakaInstant(start)?:return null;val until=dhakaInstant(end)?:return null
 return if(checked(r,"driver")&&capabilities.canOffer&&whenMs(from)!!>now&&whenMs(until)!!>whenMs(from)!!)buildJsonObject{
 put("action","offer");put("subOrderId",subOrderId);put("expectedAssignmentId",a);put("startsAt",from);put("endsAt",until)}else null}
internal fun SlotIndex.book(r:ShipmentRoute,p:SlotRecord,now:Long):JsonObject?{
 if(!checked(r,"buyer")||!capabilities.canBook||p !in offers||p.available!=true||whenMs(p.startsAt)!!<=now)return null
 return buildJsonObject{put("action","book");put("subOrderId",subOrderId);put("expectedAssignmentId",p.assignmentId);put("offerId",p.id);put("offerRevision",p.revision!!);put("previousBookingId",currentBooking?.id?.let(::JsonPrimitive)?:JsonNull)}}
internal fun SlotHistory.checked(r:ShipmentRoute)=orderId==r.order&&subOrderId==r.shipment&&cursorOK(nextCursor)&&items.distinctBy{it.id}.size==items.size&&items.all{it.kind=="booking"&&it.checked(r)}
internal fun SlotRecord.originalOf(r:ShipmentRoute,v:JsonObject)=checked(r)&&assignmentId==v["expectedAssignmentId"]?.jsonPrimitive?.content&&subOrderId==v["subOrderId"]?.jsonPrimitive?.content&&when(v["action"]?.jsonPrimitive?.content){
 "book"->kind=="booking"&&offerId==v["offerId"]?.jsonPrimitive?.content&&offerRevision==v["offerRevision"]?.jsonPrimitive?.intOrNull&&replacesBookingId==v["previousBookingId"]?.jsonPrimitive?.contentOrNull
 "offer"->kind=="offer"&&whenMs(startsAt)==whenMs(v["startsAt"]?.jsonPrimitive?.content)&&whenMs(endsAt)==whenMs(v["endsAt"]?.jsonPrimitive?.content)
 else->false}
