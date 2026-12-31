package com.zylod.wholesale.ui.account
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
class ReviewedNotificationContractTest{
 private val off=NoticeValue(JsonPrimitive(false),"platform_default",0)
 @Test fun promotionsAreIndependent(){val c=noticeCommand("owner",mapOf("pushPromotions" to NoticeChange(off,JsonPrimitive(true)),"emailPromotions" to NoticeChange(off,JsonPrimitive(false)),"pushDelivery" to NoticeChange(off,JsonPrimitive(true))))!!;assertEquals(mapOf("pushPromotions" to "opt_in","emailPromotions" to "opt_out"),c.promotionDecisions);assertFalse("inAppPromotions" in c.changes)}
 @Test fun quietHoursAreExactAndReviewedTogether(){val orig=NoticeValue(quietValue(false,null,null,null),"platform_default",0)
 fun cmd(v:JsonElement)=noticeCommand("o",mapOf("quietHours" to NoticeChange(orig,v)))
 assertNotNull(cmd(quietValue(true,"২২:৩০","০৬:১৫","Asia/Dhaka")));assertNull(cmd(quietValue(true,"22:30","22:30","Asia/Dhaka")));assertNull(cmd(quietValue(true,"23:90","07:00","Asia/Dhaka")));assertNull(cmd(quietValue(true,"22:30","07:00",null)));assertNotNull(cmd(quietValue(false,null,null,null)))}
 @Test fun notDeliveryOrSharedConsent(){val c=noticeCommand("first",mapOf("inAppPromotions" to NoticeChange(off,JsonPrimitive(true))))!!;val r=NoticeReceipt("row","first","owner_reviewed_notification_preferences",c.changes,c.promotionDecisions,mapOf("inAppPromotions" to NoticeValue(JsonPrimitive(true),"owner_reviewed",1)),"2026-12-31T20:00:00Z",false,false)
 assertTrue(r.valid("first",c));assertFalse(r.valid("second",c));assertFalse(r.copy(deliveryConfirmed=true).valid("first",c));assertFalse(r.copy(results=mapOf("inAppPromotions" to off)).valid("first",c));assertFalse(r.copy(promotionDecisions=emptyMap()).valid("first",c))}
}
