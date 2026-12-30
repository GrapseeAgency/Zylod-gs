package com.zylod.wholesale.ui.auth

import com.zylod.wholesale.data.api.LoginResponse
import com.zylod.wholesale.data.api.OtpVerifyResponse
import com.zylod.wholesale.data.api.RegisterRequest
import com.zylod.wholesale.data.api.TwoFactorVerifyRequest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.*
import org.junit.Test

class AuthChallengeContractTest {
    val codec=Json{ignoreUnknownKeys=true;explicitNulls=false}
    @Test fun passwordChallengeAndCanonicalBengaliCodeTravelOnVerifiedWire(){
        val synthetic="a".repeat(64)
        val challenge=codec.decodeFromString(LoginResponse.serializer(),"""{"success":true,"requires2FA":true,"userId":"buyer","challengeToken":"$synthetic","methods":["authenticator"]}""")
        assertTrue(challenge.requires2FA);assertNull(challenge.token)
        val body=TwoFactorVerifyRequest("buyer",asciiAuthDigits("০১২৩৪৫"),"authenticator",challenge.challengeToken)
        val fields=codec.parseToJsonElement(codec.encodeToString(TwoFactorVerifyRequest.serializer(),body)).jsonObject
        assertEquals("012345",fields["code"]?.jsonPrimitive?.content)
        assertEquals(synthetic,fields["challengeToken"]?.jsonPrimitive?.content)
        assertEquals("০১২৩৪৫",bnAuthDigits("012345"))
    }
    @Test fun verifiedRegistrationProofHasItsOwnWireFieldNotClientFlags(){
        val proof="b".repeat(64)
        val verified=codec.decodeFromString(OtpVerifyResponse.serializer(),"""{"success":true,"verified":true,"registrationProof":"$proof"}""")
        val register=RegisterRequest(userType="buyer",authProvider="phone_otp",phone="01700000000",registrationProof=verified.registrationProof)
        val objectFields=codec.parseToJsonElement(codec.encodeToString(RegisterRequest.serializer(),register)).jsonObject
        assertEquals(proof,objectFields["registrationProof"]?.jsonPrimitive?.content)
        assertFalse(objectFields.containsKey("isPhoneVerified"))
        assertFalse(objectFields.containsKey("isEmailVerified"))
    }
}
