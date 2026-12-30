package com.zylod.wholesale.ui.auth

import com.zylod.wholesale.data.api.ProfileMeDto
import com.zylod.wholesale.data.api.OtpVerifyRequest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.*
import org.junit.Test

class ContactVerificationContractTest {
    private val profile = ProfileMeDto(id = "fixture-user", phone = "+8801712345678",
        email = "fixture@example.invalid", isPhoneVerified = false, isEmailVerified = true)
    @Test fun selectedChannelUsesOwnCurrentContactAndActualFlag() {
        assertEquals("verify_phone", VerificationChannel.PHONE.purpose)
        assertEquals(profile.phone, VerificationChannel.PHONE.target(profile))
        assertFalse(VerificationChannel.PHONE.confirmed(profile))
        assertTrue(VerificationChannel.PHONE.confirmed(profile.copy(isPhoneVerified = true)))
        assertEquals("verify_email", VerificationChannel.EMAIL.purpose)
        assertEquals(profile.email, VerificationChannel.EMAIL.target(profile))
        assertTrue(VerificationChannel.EMAIL.confirmed(profile))
        assertNull(VerificationChannel.EMAIL.target(profile.copy(email = null)))
        assertTrue(VerificationChannel.PHONE.matches(profile, profile.id, profile.phone!!))
    }
    @Test fun ordinaryVerificationRequestsUseDistinctPurposeFields() {
        val request = OtpVerifyRequest(profile.email!!, "123456", VerificationChannel.EMAIL.purpose)
        val wire = Json.parseToJsonElement(Json.encodeToString(OtpVerifyRequest.serializer(), request)).jsonObject
        assertEquals("\"verify_email\"", wire["purpose"].toString())
        assertEquals("\"fixture@example.invalid\"", wire["phoneOrEmail"].toString())
        assertEquals("\"123456\"", wire["code"].toString())
    }
}
