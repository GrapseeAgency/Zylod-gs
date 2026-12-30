package com.zylod.wholesale.ui.screens

import com.zylod.wholesale.data.api.ProductDetailDto
import com.zylod.wholesale.data.api.ProductQaItemDto
import org.junit.Assert.*
import org.junit.Test

class NativeProductQaTest {
    @Test fun exactApprovedProductAndValidPage() {
        val p=ProductDetailDto("p","Synthetic")
        assertTrue(qaPublicProduct(p,"p"))
        assertFalse(qaPublicProduct(p,"other"))
        assertFalse(qaPublicProduct(p.copy(isApproved=false),"p"))
        val row=ProductQaItemDto("q","Valid question")
        assertTrue(validQaArchive(QaArchive(true,false,1,listOf(row),2,true,"next")))
        assertFalse(validQaArchive(QaArchive(true,false,1,listOf(row),2,true,null)))
        assertFalse(validQaArchive(QaArchive(true,false,2,listOf(row,row),2,false)))
    }
    @Test fun receiptNeedsExactQuestionProductAndReplayState() {
        val rec=QaFilingData("q","p","Actual question","2026-01-01")
        assertEquals(rec,exactQaReceipt("p","Actual question",201,QaFilingReceipt(true,false,rec)))
        assertEquals(rec,exactQaReceipt("p","Actual question",200,QaFilingReceipt(true,true,rec)))
        assertNull(exactQaReceipt("other","Actual question",201,QaFilingReceipt(true,false,rec)))
        assertNull(exactQaReceipt("p","Edited question",201,QaFilingReceipt(true,false,rec)))
        assertNull(exactQaReceipt("p","Actual question",201,QaFilingReceipt(true,true,rec)))
        assertFalse(validQaDraft("   "))
        assertTrue(validQaDraft("প্রশ্নটি কী?"))
    }

    @Test fun supplierAnswerReceiptIsBoundToTheExactQuestion() {
        val ack=QaAnswerReceipt(true,QaAnswerData("q1","2026-01-01"))
        assertEquals("q1",exactQaAnswer("q1",200,ack)?.id)
        assertNull(exactQaAnswer("q2",200,ack))
        assertNull(exactQaAnswer("q1",409,ack))
    }
}
