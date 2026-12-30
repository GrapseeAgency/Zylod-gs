package com.zylod.wholesale.ui.commerce

import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.*
import org.junit.Test

class CheckoutCapabilityTest {
    @Test fun pausedProgramMustBeExplicitServerStatus() {
        assertTrue(couponPaused(CouponFundingProgram(false,"OFFER_PROGRAM_UNAVAILABLE","Recorded pause")))
        assertFalse(couponPaused(CouponFundingProgram(true,"OFFER_PROGRAM_UNAVAILABLE")))
        assertFalse(couponPaused(null))
        assertFalse(couponPaused(CouponFundingProgram(false,"OTHER")))
        val body=buildJsonObject{put("code","CREDIT_UNAVAILABLE")}
        assertTrue(creditPaused(503,body))
        assertFalse(creditPaused(500,body))
        assertFalse(creditPaused(503,null))
    }
    @Test fun couponIdentityAndWalletAreNotCreditApproval() {
        val record=RecordedCoupon("voucher","Synthetic",redeemable=false)
        assertEquals(record,exactRecordedCoupon("voucher",record))
        assertNull(exactRecordedCoupon("other",record))
        assertEquals(12.5,validWalletCredit(WalletCreditRecord(12.5,"BDT"))?.balance)
        assertNull(validWalletCredit(WalletCreditRecord(12.5,"USD")))
    }
}
