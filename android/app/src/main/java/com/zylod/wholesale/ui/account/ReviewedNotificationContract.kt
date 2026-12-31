package com.zylod.wholesale.ui.account

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import retrofit2.Response
import retrofit2.http.*

internal val noticeBooleanKeys=listOf("pushOrderUpdates","pushDelivery","pushPriceDrops","pushBackInStock","pushChat","pushSystem","pushPromotions","emailOrderUpdates","emailDelivery","emailPriceDrops","emailBackInStock","emailPromotions","inAppPromotions","digestEnabled","mentionNotify")
internal val promoKeys=setOf("pushPromotions","emailPromotions","inAppPromotions")
private val noticeKeys=noticeBooleanKeys.toSet()+setOf("notificationSound","quietHours")
private val sounds=setOf("default","chime","silent","vibrate")
@Serializable internal data class NoticeValue(val value:JsonElement,val source:String,val revision:Int)
@Serializable internal data class NoticeChange(val expected:NoticeValue,val value:JsonElement)
@Serializable internal data class NoticeCommand(val ownerId:String,val changes:Map<String,NoticeChange>,val promotionDecisions:Map<String,String>)
@Serializable internal data class NoticeView(val ownerId:String,val accountRecordExists:Boolean,val source:String,val fields:Map<String,NoticeValue>,val soundChoices:List<String>,val quietHoursZones:List<String>)
@Serializable internal data class NoticeReceipt(val id:String,val ownerId:String,val source:String,val changes:Map<String,NoticeChange>,val promotionDecisions:Map<String,String>,val results:Map<String,NoticeValue>,val filedAt:String,val deliveryConfirmed:Boolean,val newsletterEnrollmentChanged:Boolean)
@Serializable internal data class NoticeRead(val success:Boolean,val data:NoticeView?)
@Serializable internal data class NoticeFiled(val success:Boolean,val data:NoticeReceipt?)
internal interface NoticeApi{
 @GET("api/notifications/preferences") suspend fun read():Response<NoticeRead>
 @PATCH("api/notifications/preferences") suspend fun file(@Header("Idempotency-Key") key:String,@Body cmd:NoticeCommand):Response<NoticeFiled>
 @GET("api/notifications/preferences") suspend fun original(@Header("Idempotency-Key") key:String):Response<NoticeFiled>
}
internal fun noticeTime(s:String)=s.map{if(it in '০'..'৯')('0'.code+it.code-'০'.code).toChar()else it}.joinToString("")
internal fun quietValue(enabled:Boolean,start:String?,end:String?,zone:String?)=buildJsonObject{put("enabled",enabled);put("start",start?.let(::noticeTime)?.let(::JsonPrimitive)?:JsonNull);put("end",end?.let(::noticeTime)?.let(::JsonPrimitive)?:JsonNull);put("timeZone",zone?.let(::JsonPrimitive)?:JsonNull)}
private fun validValue(k:String,v:JsonElement,write:Boolean):Boolean=when(k){
 in noticeBooleanKeys->v is JsonPrimitive&&!v.isString&&v.booleanOrNull!=null
 "notificationSound"->v is JsonPrimitive&&v.isString&&v.content.length<=120&&(!write||v.content in sounds)
 "quietHours"->if(v !is JsonObject||v.keys!=setOf("enabled","start","end","timeZone"))false else {
  val enabled=(v["enabled"] as? JsonPrimitive)?.takeUnless{it.isString}?.booleanOrNull
  val parts=listOf("start","end","timeZone").map{v[it]};val strict=Regex("(?:[01][0-9]|2[0-3]):[0-5][0-9]")
  enabled!=null&&parts.all{it==JsonNull||it is JsonPrimitive&&it.isString&&it.content.length<=100}&&(!write||(parts.all{it==JsonNull}&&!enabled)||(listOf(0,1).all{strict.matches((parts[it] as? JsonPrimitive)?.content.orEmpty())}&&parts[0]!=parts[1]&&parts[2]==JsonPrimitive("Asia/Dhaka")))
 };else->false
}
internal fun NoticeValue.valid(k:String)=source in setOf("platform_default","legacy_record_unattributed","owner_reviewed")&&revision>=0&&(source!="owner_reviewed"||revision>0)&&validValue(k,value,false)
internal fun NoticeView.valid(owner:String)=owner.isNotBlank()&&ownerId==owner&&source in setOf("platform_defaults","legacy_account_record","reviewed_account_record")&&fields.keys.containsAll(noticeKeys)&&noticeKeys.all{fields[it]?.valid(it)==true}&&soundChoices.toSet()==sounds&&"Asia/Dhaka" in quietHoursZones
internal fun noticeCommand(owner:String,changes:Map<String,NoticeChange>):NoticeCommand?{
 if(owner.isBlank()||changes.isEmpty()||changes.any{(k,c)->!c.expected.valid(k)||!validValue(k,c.value,true)})return null
 return NoticeCommand(owner,changes.toMap(),changes.filterKeys{it in promoKeys}.mapValues{if(it.value.value==JsonPrimitive(true))"opt_in"else "opt_out"})
}
internal fun NoticeReceipt.valid(who:String,cmd:NoticeCommand?=null):Boolean{
 if(id.isBlank()||ownerId!=who||source!="owner_reviewed_notification_preferences"||filedAt.isBlank()||deliveryConfirmed||newsletterEnrollmentChanged)return false
 val actual=noticeCommand(who,changes)?:return false
 return actual.promotionDecisions==promotionDecisions&&(cmd==null||actual==cmd)&&results.keys==changes.keys&&results.all{(k,r)->val c=changes.getValue(k);r.source=="owner_reviewed"&&r.valid(k)&&r.revision>c.expected.revision&&r.value==c.value}
}
