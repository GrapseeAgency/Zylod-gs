package com.zylod.wholesale.ui.checkout

import com.zylod.wholesale.data.api.CheckoutApi
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread

class CheckoutReceiptReadTest {
    @Test fun noErrorIsProofOfAnOrderOrPermissionToReleaseTheOriginalKey(){
        assertEquals(CheckoutReceiptCheck.NOT_RECORDED,receiptReadFailure(404,"CHECKOUT_RECEIPT_NOT_FOUND"))
        assertEquals(CheckoutReceiptCheck.UNAVAILABLE,receiptReadFailure(404,null)) // including old-deployment HTML
        assertEquals(CheckoutReceiptCheck.MISMATCH,receiptReadFailure(409,null))
        listOf(200,201,429,500,503).forEach{assertEquals(CheckoutReceiptCheck.UNAVAILABLE,receiptReadFailure(it,null))}
        assertEquals(CheckoutReceiptCheck.INVALID,receiptReadFailure(400,null))
    }
    @Test fun partialOrMismatchedReceiptsAreNotPresentedAsConfirmedOrders(){
        fun valid(method:String?="cod",total:Double?=41.25,shipping:Double?=0.0,number:String?="Z-QA-31")=
            originalReceiptMatches("fixture-order-id",number,total,shipping,method,"cod")
        assertTrue(valid()); assertTrue(valid(total=0.0))
        assertFalse(valid(method="wallet"));assertFalse(valid(total=null));assertFalse(valid(total=Double.NaN))
        assertFalse(valid(shipping=null));assertFalse(valid(shipping=-1.0));assertFalse(valid(number=""))
    }
    @Test fun placedIsNotPaidAndPendingCashIsNotAnOnlineTransfer(){
        assertEquals(ReceiptPaymentEvidence.COD_UNPAID,receiptPaymentEvidence("unpaid","cod",null,"pending-cash"))
        assertEquals(ReceiptPaymentEvidence.MANUAL_PENDING,receiptPaymentEvidence("unpaid","bank_transfer",null,"pending-bank"))
        assertEquals(ReceiptPaymentEvidence.WALLET_SETTLED,receiptPaymentEvidence("paid","wallet","original-debit",null))
        assertEquals(ReceiptPaymentEvidence.UNKNOWN,receiptPaymentEvidence("paid","wallet",null,null))
        assertEquals(ReceiptPaymentEvidence.UNKNOWN,receiptPaymentEvidence("paid","mobile_banking",null,"pending-mobile"))
    }
    @Test fun actualRetrofitReadSendsUntouchedOriginalBytesAndNeverCallsOrderWriter() {
        val json=Json{ignoreUnknownKeys=true}
        // The fractional quantity, historical nullable pack and address revision are part of the original request.
        val original="""{"shippingAddressId":"fixture-address","expectedShippingAddressRevision":"adr1:7:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","paymentMethod":"cod","acceptSeparateShipping":true,"cartItemIds":["fixture-cart"],"items":[{"productId":"fixture-yarn","quantity":0.25,"expectedUnitPrice":7.5,"expectedPurchaseBasis":{"unit":"kg","bundleSize":null}}]}"""
        val key="89c1f120-3d8b-4df6-9e32-a56efabd870a"
        val requests=mutableListOf<Triple<String,String?,String>>()
        val responses=listOf(
          404 to """{"success":false,"code":"CHECKOUT_RECEIPT_NOT_FOUND"}""",
          409 to """{"success":false,"error":"Different original intent"}""",
          200 to """{"success":true,"data":{"orderId":"fixture-1","orderNumber":"QA-BN-31","totalAmount":1.88,"shippingFee":0,"paymentStatus":"unpaid","paymentMethod":"cod"}}""")
        ServerSocket(0,4,InetAddress.getByName("127.0.0.1")).use { server ->
            server.soTimeout=7000
            var serverFailure:Throwable?=null
            val worker=thread(isDaemon=true) {
                try { for ((status,reply) in responses) server.accept().use { socket ->
                    socket.soTimeout=4000
                    val reader=socket.getInputStream().bufferedReader(Charsets.US_ASCII)
                    val request=reader.readLine()
                    val headers=generateSequence{reader.readLine()?.takeIf{it.isNotEmpty()}}.associate {
                        it.substringBefore(':').lowercase() to it.substringAfter(':').trim()
                    }
                    val n=headers.getValue("content-length").toInt()
                    require(n in 1..4096)
                    val buffer=CharArray(n);var p=0
                    while(p<n){val read=reader.read(buffer,p,n-p);require(read>0);p+=read}
                    requests+=Triple(request,headers["idempotency-key"],String(buffer))
                    val reason=when(status){404->"Not Found";409->"Conflict";else->"OK"}
                    val response="HTTP/1.1 $status $reason\r\nContent-Type: application/json\r\nContent-Length: ${reply.toByteArray().size}\r\nConnection: close\r\n\r\n$reply"
                    socket.getOutputStream().write(response.toByteArray())
                } } catch(t:Throwable){serverFailure=t}
            }
            val api=Retrofit.Builder().baseUrl("http://127.0.0.1:${server.localPort}/")
                .addConverterFactory(json.asConverterFactory("application/json".toMediaType())).build().create(CheckoutApi::class.java)
            runBlocking{
                for ((status,_) in responses) {
                    val response=api.originalCartReceipt(key,original.toRequestBody("application/json".toMediaType()))
                    assertEquals(status,response.code())
                    if(status==200) assertEquals("fixture-1",response.body()?.data?.orderId)
                    else response.errorBody()?.close()
                }
            }
            worker.join(7500);assertFalse(worker.isAlive);serverFailure?.let{throw it}
            assertEquals(List(3){Triple("POST /api/orders/receipt HTTP/1.1",key,original)},requests)
        }
    }
}
