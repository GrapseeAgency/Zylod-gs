package com.zylod.wholesale.ui.orderdetail

import com.zylod.wholesale.data.api.OrderDetailOrder
import com.zylod.wholesale.data.api.OrderReceivingRecord
import org.junit.Assert.*
import org.junit.Test

class OrderReceivingAccountTest {
 private val order=OrderDetailOrder("o",orderNumber="ZY-1")
 private val bank=OrderReceivingRecord("o","ZY-1","bank_transfer",null,"Fixture Bank","TEST-ACCOUNT","ZY-1")
 @Test fun bankRequiresExactOrderReferenceAndConfiguredBank(){
    assertEquals(bank,recordedReceivingAccount(order,ReceivingMethod.BANK,bank))
    for(r in listOf(bank.copy(orderId="other"),bank.copy(reference=null),bank.copy(orderNumber="old"),bank.copy(bankName=""),bank.copy(brand="bKash"),bank.copy(receivingAccount=" ")))assertNull(recordedReceivingAccount(order,ReceivingMethod.BANK,r))
 }
 @Test fun mobileCannotFallBackToOtherAccountOrBank(){
    val mobile=bank.copy(method="mobile_banking",brand="bKash",bankName=null,receivingAccount="TEST-BKASH")
    assertEquals(mobile,recordedReceivingAccount(order,ReceivingMethod.BKASH,mobile))
    assertNull(recordedReceivingAccount(order,ReceivingMethod.NAGAD,mobile));assertNull(recordedReceivingAccount(order,ReceivingMethod.BANK,mobile))
    assertNull(recordedReceivingAccount(order,ReceivingMethod.BKASH,mobile.copy(bankName="unrelated")))
    assertNull(recordedReceivingAccount(order.copy(orderNumber=null),ReceivingMethod.BKASH,mobile))
 }
}
