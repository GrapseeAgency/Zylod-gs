package com.zylod.wholesale.ui.finance
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Response
class CreditAvailabilityTest{
 private val json=Json{ignoreUnknownKeys=true}
 private fun error(code:Int,body:String)=readCreditAvailability(Response.error(code,body.toResponseBody("application/json".toMediaType())),json)
 @Test fun onlyExactCapabilityErrorIsUnavailable(){
    assertEquals(CreditAvailability.Unavailable,error(503,"""{"code":"CREDIT_UNAVAILABLE"}"""));assertEquals(CreditAvailability.ReadError,error(503,"maintenance"));assertEquals(CreditAvailability.ReadError,error(500,"""{"code":"CREDIT_UNAVAILABLE"}"""))
 }
 @Test fun historicalFacilityOrNumberIsNotCurrentUnderwriting(){
    for(s in listOf("""{"data":{"creditLimit":25000,"status":"active"}}""","""{"score":680}""")){
        assertEquals(CreditAvailability.Unverified,readCreditAvailability(Response.success(s.toResponseBody()),json))}
 }
 @Test fun accessThrottleAndServiceErrorsStayDistinct(){
    assertEquals(CreditAvailability.Login,error(401,""));assertEquals(CreditAvailability.Denied,error(403,""));assertEquals(CreditAvailability.Hidden,error(404,""));assertEquals(CreditAvailability.Limited,error(429,""))
    assertEquals(CreditAvailability.ReadError,error(503," ".repeat(8193)+"""{"code":"CREDIT_UNAVAILABLE"}"""))
 }
}
