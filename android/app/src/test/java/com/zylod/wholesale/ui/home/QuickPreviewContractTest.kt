package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.theme.ZylodLanguage
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread

class QuickPreviewContractTest {
    private val codec=Json { ignoreUnknownKeys=true;explicitNulls=false }
    private val wire="""{"success":true,"data":{"id":"bundle-1","name":"Sample cookware","unit":"pcs","currency":"BDT","basePrice":100.5,"bundleSize":12,"moq":2,"stockQuantity":40,"isActive":true,"isApproved":true,"priceTiers":[],"variants":[{"id":"red","variantName":"Color","variantValue":"Red","sku":"PACK-R","stockQuantity":10,"priceOverride":74.5},{"id":"blue","variantName":"Color","variantValue":"Blue","sku":"PACK-B","stockQuantity":1,"priceOverride":20}]}}"""
    private fun parse()=codec.decodeFromString<ApiEnvelope<ProductDetailDto>>(wire)
    @Test fun exactReadUsesProductEndpointAndRecordedOptionInsteadOfTwentyUnrelatedListings() = runBlocking {
        ServerSocket(0,1,InetAddress.getLoopbackAddress()).use { server ->
            // Bind to numeric loopback independently of any configured app/deployed origin.
            val location=if(server.inetAddress.hostAddress.contains(':')) "[${server.inetAddress.hostAddress}]" else server.inetAddress.hostAddress
            val origin="http://$location:${server.localPort}"
            var line:String?=null
            val worker=thread(isDaemon=true){
                server.accept().use{sock->
                    val rd=sock.getInputStream().bufferedReader()
                    line=rd.readLine()
                    while(!rd.readLine().isNullOrEmpty()) {}
                    val bytes=wire.toByteArray();sock.getOutputStream().apply{
                        write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray());write(bytes);flush()
                    }
                }
            }
            val api=Retrofit.Builder().baseUrl(origin+"/").addConverterFactory(codec.asConverterFactory("application/json".toMediaType())).build().create(ProductDetailApi::class.java)
            val r=api.product("bundle-1");worker.join(3000)
            assertEquals("GET /api/products/bundle-1 HTTP/1.1",line)
            val view=quickPreview("bundle-1","red",origin,r.code(),r.body()) as QuickPreview.Ready
            assertEquals("PACK-R",recordedSku(view.option?.skuWire))
            val terms=homeCommercialText(view.offer,ZylodLanguage.Bengali)
            assertEquals("৳৭৪.৫০",terms.price);assertEquals("ন্যূনতম ২ বান্ডিল",terms.minimum);assertEquals("প্রতি বান্ডিলে ১২ পিস",terms.contents)
            assertEquals(origin,view.catalogOrigin)
        }
    }
    @Test fun unavailableOptionIsNotReplacedByCheapSibling() {
        assertEquals(QuickPreview.OptionGone,quickPreview("bundle-1","gone","loopback",200,parse()))
        val selected=quickPreview("bundle-1","blue","loopback",200,parse()) as QuickPreview.Ready
        assertEquals("blue",selected.option?.id);assertNull(selected.offer.price)
    }
    @Test fun expiredSelectionAndUnavailableServerAreSeparateStates() {
        assertEquals(QuickPreview.NoSelection,quickPreview("",null,"loopback",200,parse()))
        assertEquals(QuickPreview.Gone,quickPreview("bundle-1",null,"loopback",404,null))
        assertEquals(QuickPreview.Failed,quickPreview("bundle-2",null,"loopback",200,parse()))
        assertEquals(QuickPreview.Failed,quickPreview("bundle-1",null,"loopback",503,null))
        val withdrawn=parse().let { it.copy(data=it.data!!.copy(isActive=false)) }
        assertEquals(QuickPreview.Gone,quickPreview("bundle-1",null,"loopback",200,withdrawn))
    }
}
