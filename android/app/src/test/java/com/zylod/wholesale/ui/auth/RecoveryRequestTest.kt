package com.zylod.wholesale.ui.auth

import org.junit.Assert.*
import org.junit.Test

class RecoveryRequestTest {
    @Test fun onlyExplicitAcknowledgmentCanOpenReceipt() {
        assertEquals(RecoveryResult.Acknowledged, recoveryResult(200, true))
        assertEquals(RecoveryResult.Unconfirmed, recoveryResult(200, false))
        assertEquals(RecoveryResult.Unconfirmed, recoveryResult(500, true))
    }
    @Test fun validationThrottlingAndProviderFailureAreDifferent() {
        assertEquals(RecoveryResult.InvalidAddress, recoveryResult(400, false))
        assertEquals(RecoveryResult.RateLimited, recoveryResult(429, false))
        assertEquals(RecoveryResult.Unavailable, recoveryResult(503, false))
    }
    @Test fun addressIsCanonicalOnlyInsideOperationAndMaskedOnReview() {
        assertEquals("buyer@example.invalid", recoveryAddress("  Buyer@Example.Invalid "))
        assertEquals("b•••@example.invalid", maskedRecoveryAddress("Buyer@Example.Invalid"))
        for (value in listOf("01৩৪৫", "broken@", "hi@.com", "a@b..c", "a@b@c.de", "two words@example.invalid"))
            assertNull(value, recoveryAddress(value))
    }
}
