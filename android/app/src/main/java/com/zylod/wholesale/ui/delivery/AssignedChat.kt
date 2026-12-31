package com.zylod.wholesale.ui.delivery

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

@Serializable internal data class ChatCapabilities(val canSend:Boolean,val canAttach:Boolean,val reason:String)
@Serializable internal data class ShipmentMessage(val id:String,val conversationId:String,val orderId:String,val subOrderId:String,val assignmentId:String,val senderRole:String,val text:String,val sentAt:String,val acknowledgement:String,val readAt:String?)
@Serializable internal data class AssignedRoom(val orderId:String,val subOrderId:String,val assignmentId:String?,val conversationId:String?,val shipmentStatus:String,val viewerRole:String,val capabilities:ChatCapabilities,val messages:List<ShipmentMessage>,val nextCursor:String?)
@Serializable internal data class ThreadEntry(val conversationId:String,val assignmentId:String,val startedAt:String)
@Serializable internal data class RoomHistory(val orderId:String,val subOrderId:String,val items:List<ThreadEntry>,val nextCursor:String?)
@Serializable internal data class MessageCommand(val subOrderId:String,val expectedAssignmentId:String,val text:String)
@Serializable internal data class ChatPending(val key:String,val command:MessageCommand)
@Serializable internal data class RoomEnvelope(val success:Boolean,val data:AssignedRoom)
@Serializable internal data class HistoryEnvelope(val success:Boolean,val data:RoomHistory)
@Serializable internal data class MessageEnvelope(val success:Boolean,val data:ShipmentMessage)
internal interface AssignedChatApi{
 @GET("api/delivery/orders/{order}/messages")suspend fun room(@Path("order")order:String,@Query("subOrderId")ship:String,@Query("assignmentId")assignment:String?=null,@Query("cursor")cursor:String?=null,@Query("limit")limit:Int=25):Response<RoomEnvelope>
 @GET("api/delivery/orders/{order}/messages")suspend fun history(@Path("order")order:String,@Query("subOrderId")ship:String,@Query("view")view:String="history",@Query("cursor")cursor:String?=null,@Query("limit")limit:Int=25):Response<HistoryEnvelope>
 @GET("api/delivery/orders/{order}/messages")suspend fun original(@Path("order")order:String,@Query("subOrderId")ship:String,@Header("Idempotency-Key")key:String):Response<MessageEnvelope>
 @POST("api/delivery/orders/{order}/messages")suspend fun send(@Path("order")order:String,@Header("Idempotency-Key")key:String,@Body command:MessageCommand):Response<MessageEnvelope>
}
internal fun ShipmentMessage.checked(r:ShipmentRoute)=id.isNotBlank()&&conversationId.isNotBlank()&&orderId==r.order&&subOrderId==r.shipment&&assignmentId.isNotBlank()&&
 senderRole in setOf("buyer","driver")&&text.isNotBlank()&&text.length<=1600&&whenMs(sentAt)!=null&&acknowledgement=="recorded"&&readAt==null
internal fun AssignedRoom.checked(r:ShipmentRoute,role:String,wanted:String?=null)=orderId==r.order&&subOrderId==r.shipment&&viewerRole==role&&role in setOf("buyer","driver")&&
 (wanted==null||wanted==assignmentId)&&!capabilities.canAttach&&capabilities.canSend==(capabilities.reason=="active")&&(!capabilities.canSend||!assignmentId.isNullOrBlank())&&
 (conversationId==null&&messages.isEmpty()||!conversationId.isNullOrBlank()&&!assignmentId.isNullOrBlank())&&(nextCursor==null||nextCursor.length in 1..1000)&&
 messages.map{it.id}.distinct().size==messages.size&&messages.all{it.checked(r)&&it.assignmentId==assignmentId&&it.conversationId==conversationId}
internal fun RoomHistory.checked(r:ShipmentRoute)=orderId==r.order&&subOrderId==r.shipment&&(nextCursor==null||nextCursor.length in 1..1000)&&
 items.map{it.conversationId}.distinct().size==items.size&&items.map{it.assignmentId}.distinct().size==items.size&&items.all{it.assignmentId.isNotBlank()&&it.conversationId.isNotBlank()&&whenMs(it.startedAt)!=null}
internal fun AssignedRoom.command(raw:String):MessageCommand?{val body=raw.trim();val a=assignmentId?:return null
 return if(capabilities.canSend&&capabilities.reason=="active"&&body.length in 1..1600)MessageCommand(subOrderId,a,body)else null}
internal fun ShipmentMessage.originalOf(r:ShipmentRoute,role:String,v:MessageCommand)=checked(r)&&senderRole==role&&assignmentId==v.expectedAssignmentId&&subOrderId==v.subOrderId&&text==v.text
