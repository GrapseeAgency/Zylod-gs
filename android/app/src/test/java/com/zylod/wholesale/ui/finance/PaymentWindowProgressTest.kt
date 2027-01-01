package com.zylod.wholesale.ui.finance
import org.junit.Assert.*
import org.junit.Test
class PaymentWindowProgressTest{
 @Test fun oldIdleFrameDoesNotEatNextTap(){val r=PaymentWindowRequest(1,"row20");assertNull(r.result(20,false,null,"row20"));assertNull(r.result(20,true,null,"row20"));assertEquals(1,r.result(40,false,null,"row40"));val last=PaymentWindowRequest(2,"row40");assertEquals(2,last.result(45,false,null,null))}
 @Test fun realErrorsAndExhaustedWindowDoNotJump(){val r=PaymentWindowRequest(1,"row20");assertEquals(-1,r.result(20,false,503,"row20"));assertEquals(-1,r.result(20,false,null,null))}
}
