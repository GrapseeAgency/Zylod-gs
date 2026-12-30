package com.zylod.wholesale.ui.auth

import com.zylod.wholesale.session.resetLinkOrigin
import org.junit.Assert.*
import org.junit.Test

class PasswordResetFlowTest {
    @Test fun usesTheConfiguredIssuingOriginRatherThanDefaultDiscovery() {
        val origins = listOf("https://app.example.invalid","https://market.example.invalid")
        assertEquals(origins[1], resetLinkOrigin("https://market.example.invalid/reset-password?token=fixture", origins))
        assertNull(resetLinkOrigin("zylod://reset-password?token=fixture", origins))
        assertNull(resetLinkOrigin("https://other.example.invalid/reset-password", origins))
        assertNull(resetLinkOrigin("http://market.example.invalid/reset-password", origins))
    }
    @Test fun localRulesMatchTheActualWriteContract() {
        assertEquals(PasswordRule.Missing, passwordResetRule("",""))
        assertEquals(PasswordRule.Short, passwordResetRule("১২৩৪","১২৩৪"))
        assertEquals(PasswordRule.Mismatch, passwordResetRule("আটটি অক্ষর","অন্যান্য"))
        assertNull(passwordResetRule("আটটি অক্ষর","আটটি অক্ষর"))
    }
    @Test fun exactPositiveAcknowledgementOnlyCanDeclareChanged() {
        assertEquals(ResetOutcome.Updated,resetOutcome(200,true,null))
        assertEquals(ResetOutcome.Unknown,resetOutcome(200,false,null))
        assertEquals(ResetOutcome.Unknown,resetOutcome(500,false,null))
        assertEquals(ResetOutcome.Expired,resetOutcome(400,false,"Invalid or expired reset token"))
        assertEquals(ResetOutcome.Declined,resetOutcome(400,false,"All fields are required"))
        assertEquals(ResetOutcome.Limited,resetOutcome(429,false,null))
    }
}
