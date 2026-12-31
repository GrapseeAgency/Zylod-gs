package com.zylod.wholesale.ui.delivery
import org.junit.Assert.*
import org.junit.Test

class AssignedChatTest{
 private val r=ShipmentRoute("o","s")
 private val m=ShipmentMessage("m","t","o","s","a","buyer","দোকান খোলা।","2026-01-02T06:00:00Z","recorded",null)
 private val a=AssignedRoom("o","s","a","t","shipped","buyer",ChatCapabilities(true,false,"active"),listOf(m),null)
 @Test fun scopeAndAcknowledgementAreIndependentOfCarrierStatus(){
   assertTrue(a.checked(r,"buyer"));assertFalse(a.checked(r,"driver"));assertFalse(a.checked(r,"buyer","new"))
   assertFalse(a.copy(messages=listOf(m.copy(subOrderId="sibling"))).checked(r,"buyer"))
   assertFalse(a.copy(messages=listOf(m.copy(readAt=m.sentAt))).checked(r,"buyer"));assertFalse(a.copy(messages=listOf(m.copy(acknowledgement="delivered"))).checked(r,"buyer"))
   assertFalse(a.copy(capabilities=a.capabilities.copy(canAttach=true)).checked(r,"buyer"))
 }
 @Test fun onlyPinnedCurrentAssignmentMayOwnACommand(){
   val body=a.command("  গেটে আসুন। ")!!;assertEquals(MessageCommand("s","a","গেটে আসুন।"),body)
   assertFalse(m.originalOf(r,"buyer",body));assertTrue(m.originalOf(r,"buyer",body.copy(text=m.text)))
   assertFalse(m.originalOf(r,"buyer",body.copy(expectedAssignmentId="new",text=m.text)));assertNull(a.command("  "));assertNull(a.command("a".repeat(1601)))
   assertNull(a.copy(capabilities=a.capabilities.copy(canSend=false,reason="assignment_closed")).command("অন্য"))
 }
 @Test fun historiesCannotMixThreads(){
   val entry=ThreadEntry("t","a",m.sentAt)
   assertTrue(RoomHistory("o","s",listOf(entry),null).checked(r));assertFalse(RoomHistory("o","s",listOf(entry,entry.copy(conversationId="t2")),null).checked(r))
   assertFalse(a.copy(assignmentId=null).checked(r,"buyer"));assertTrue(a.copy(conversationId=null,messages=emptyList()).checked(r,"buyer"))
 }
}
