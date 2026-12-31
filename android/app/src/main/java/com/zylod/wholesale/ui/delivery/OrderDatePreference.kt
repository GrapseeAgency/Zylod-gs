package com.zylod.wholesale.ui.delivery
import java.time.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import retrofit2.Response
import retrofit2.http.*

@Serializable internal data class DateTerms(val requestedDate:String,val window:String,val instructions:String?)
@Serializable internal data class CurrentDateRequest(val id:String,val requestedDate:String,val requestedCalendarDate:String?,val submittedCalendarInput:String?,val calendarDateEvidence:String,val window:String,val instructions:String?,val status:String,val confirmationStatus:String?,val createdAt:String)
@Serializable internal data class OriginalDateRequest(val id:String,val requestId:String,val orderId:String,val orderNumber:String,val requestedDate:String,val requestedCalendarDate:String,val submittedCalendarInput:String,val calendarDateEvidence:String,
 val window:String,val instructions:String?,val status:String,val confirmationStatus:String,val createdAt:String,val noticeCount:Int,val source:String,val appointmentBooked:Boolean,val carrierConfirmed:Boolean,val feeQuote:JsonElement?)
internal interface DatePreferenceApi{
 @GET("api/orders/{order}/reschedule")suspend fun list(@Path("order")o:String):Response<DispatchEnvelope<List<CurrentDateRequest>>>
 @GET("api/orders/{order}/reschedule/receipt")suspend fun original(@Path("order")o:String,@Header("Idempotency-Key")k:String):Response<DispatchEnvelope<OriginalDateRequest>>
 @POST("api/orders/{order}/reschedule")suspend fun file(@Path("order")o:String,@Header("Idempotency-Key")k:String,@Body v:DateTerms):Response<DispatchEnvelope<OriginalDateRequest>>
}
internal fun preferenceDate(input:String):LocalDate?{
 val s=input.trim().map{if(it in '০'..'৯')'0'+(it-'০')else it}.joinToString("")
 if(!s.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")))return null
 return runCatching{LocalDate.parse(s)}.getOrNull()
}
internal fun dateTerms(date:String,window:String,note:String,today:LocalDate):DateTerms?{
 val d=preferenceDate(date)?:return null;val text=note.trim();return if(d>today&&window in setOf("morning","afternoon")&&text.length<=500)DateTerms(d.toString(),window,text.ifEmpty{null})else null
}
internal fun OriginalDateRequest.matches(order:String,v:DateTerms)=id.isNotBlank()&&id==requestId&&orderId==order&&orderNumber.isNotBlank()&&requestedCalendarDate==v.requestedDate&&submittedCalendarInput==v.requestedDate&&
 calendarDateEvidence=="recorded"&&preferenceDate(requestedCalendarDate)!=null&&window==v.window&&instructions==v.instructions&&status=="pending"&&confirmationStatus=="not_confirmed"&&whenMs(createdAt)!=null&&
 noticeCount>=0&&source=="original_buyer_date_preference"&&!appointmentBooked&&!carrierConfirmed&&(feeQuote==null||feeQuote==JsonNull)
internal fun CurrentDateRequest.originalDay():String?=requestedCalendarDate?.takeIf{calendarDateEvidence=="recorded"&&it==submittedCalendarInput&&preferenceDate(it)!=null}
