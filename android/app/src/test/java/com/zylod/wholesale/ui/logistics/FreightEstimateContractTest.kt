package com.zylod.wholesale.ui.logistics

import com.zylod.wholesale.data.api.*
import java.net.*
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

class FreightEstimateContractTest {
    private val q=FreightInputs("Dhaka",0.03666,31.2)
    private val rate=FreightRateRecord("rate","zone","method","Ground",price=21.25,freeShipping=false)
    private val envelope=FreightEstimateEnvelope(true,q.district,q.weight,q.subtotal,1,listOf(rate))
    @Test fun parsedExactlyOrRejectedWithoutDefaultingMissingInputsToDhakaOrZero(){
        assertEquals(FreightDraft.Valid(q),freightDraft(" Dhaka ","০.০৩৬৬৬","৩১.২০"))
        assertEquals(FreightDraft.Valid(FreightInputs("ঢাকা",0.0,null)),freightDraft("ঢাকা","০",""))
        assertEquals(FreightDraft.Valid(FreightInputs("ঢাকা",100000.0,123456.25)),freightDraft("ঢাকা","১,০০,০০০","১,২৩,৪৫৬.২৫"))
        for(w in listOf("1e2","","100000.00001","1,2","0.00000000000000000000000000000000000000000001","-1"))
            assertEquals(FreightDraft.Invalid(FreightIssue.Weight),freightDraft("D",w,""))
        for(g in listOf("1.234","-1","xx","2,50","১২.৩.০"))
            assertEquals(FreightDraft.Invalid(FreightIssue.Subtotal),freightDraft("D","0",g))
        assertEquals(FreightDraft.Invalid(FreightIssue.District),freightDraft("  ","",""))
    }
    @Test fun volumetricNeverReducesMeasuredWeightOrRoundsOutOfRange(){
        assertEquals("12",volumetricChargeable("১২","১০","১০","১০"))
        assertEquals("0.202",volumetricChargeable("০.২","১০","১০","১০.১"))
        assertNull(volumetricChargeable("??","1","2","3"))
        assertNull(volumetricChargeable("3","0","2","3"))
        assertNull(volumetricChargeable("1","1000","1000","1000"))
    }
    @Test fun exactReadWithNoOtherInputsCanSucceed(){
        assertTrue(freightResult(q,200,envelope) is FreightResult.Quoted)
        listOf(envelope.copy(weightKg=0.0366),envelope.copy(district="Other"),envelope.copy(subtotal=0.0),
            envelope.copy(count=0),envelope.copy(data=listOf(rate.copy(price=null))),
            envelope.copy(data=listOf(rate.copy(freeShipping=true))),envelope.copy(count=2,data=listOf(rate,rate)))
            .forEach{assertEquals(FreightResult.Failed,freightResult(q,200,it))}
        assertEquals(FreightResult.NoRates,freightResult(q,200,envelope.copy(count=0,data=emptyList())))
        assertEquals(FreightResult.Conflict,freightResult(q,409,envelope))
        assertEquals(FreightResult.Limited,freightResult(q,429,envelope))
        assertEquals(FreightResult.Failed,freightResult(q,503,envelope))
    }
    @Test fun retrofitSendsOnlyExactRateInputsAndDistinguishesFailureFromFree()=runBlocking{
        ServerSocket(0,2,InetAddress.getByName("127.0.0.1")).use{server->
            val lines=mutableListOf<String>()
            val thread=thread(isDaemon=true){
                listOf(200,409).forEach{code->server.accept().use{sock->
                    val rd=sock.getInputStream().bufferedReader();lines+=rd.readLine();while(!rd.readLine().isNullOrEmpty()){}
                    val wire=if(code==200)"""{"success":true,"district":"Dhaka","weightKg":0.03666,"subtotal":31.2,"count":1,"data":[{"rateId":"rate","zoneId":"zone","methodId":"method","methodName":"Ground","price":21.25,"freeShipping":false}]}""" else """{"code":"SHIPPING_CONFIGURATION_CONFLICT"}"""
                    val b=wire.toByteArray()
                    sock.getOutputStream().apply{write("HTTP/1.1 $code Response\r\nContent-Type: application/json\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n".toByteArray());write(b);flush()}
                }}
            }
            val api=Retrofit.Builder().baseUrl("http://127.0.0.1:${server.localPort}/")
                .addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(FreightEstimateApi::class.java)
            val r=api.quote(q.district,q.weight,q.subtotal)
            assertEquals(21.25,(freightResult(q,r.code(),r.body()) as FreightResult.Quoted).rows.single().price)
            val b=api.quote(q.district,0.0,null)
            assertEquals(FreightResult.Conflict,freightResult(q,b.code(),b.body()))
            thread.join(3000)
            assertEquals(listOf("GET /api/shipping/quote?district=Dhaka&weightKg=0.03666&subtotal=31.2 HTTP/1.1","GET /api/shipping/quote?district=Dhaka&weightKg=0.0 HTTP/1.1"),lines)
        }
    }
}
