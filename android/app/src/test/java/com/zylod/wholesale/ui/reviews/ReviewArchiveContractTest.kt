package com.zylod.wholesale.ui.reviews

import com.zylod.wholesale.data.api.*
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

class ReviewArchiveContractTest {
    private val data="""{"success":true,"data":{"reviews":[{"id":"r1","rating":5,"verifiedPurchase":true,"images":["/uploads/review-media/a.png"],"author":{"role":"buyer","displayName":"Buyer fixture"},"buyer":{"id":"actor-1","privateField":"not mapped"},"replies":[{"id":"reply","rating":0,"replyToId":"r1","comment":"Actual reply","author":{"role":"supplier","displayName":"Mill","companyName":"Mill"}}]}],"summary":{"avgRating":4.6,"totalReviews":15}},"pagination":{"limit":12,"total":1,"hasMore":false,"nextCursor":null}}"""
    private val codec=Json {ignoreUnknownKeys=true;explicitNulls=false}
    private val selected=ReviewChoices(5,true,true)
    @Test fun cannotSilentlyOpenTheFirstListingOrIgnoreAConflictingTarget(){
        assertNull(selectedReviewProduct("q=wrong"));assertNull(selectedReviewProduct("otherproductId=field"))
        assertNull(selectedReviewProduct("id=x&productId=y"));assertNull(selectedReviewProduct("productId=%"))
        assertEquals("roll 12",selectedReviewProduct("slug=roll%2012"))
        assertNull(verifiedReviewProduct("chosen",ReviewedProduct("other","other","Other product")))
        assertEquals("id-12",verifiedReviewProduct("roll 12",ReviewedProduct("id-12","roll 12","Roll"))?.id)
    }
    @Test fun rootsCountAndVerifiedReceiptStayDistinctFromPublishedSupplierReplies(){
        val body=codec.decodeFromString<NativeReviewResponse>(data)
        val page=reviewArchivePage(body,selected)!!
        assertEquals(15,page.summary.totalReviews);assertEquals(1,page.matchCount);assertNull(page.next)
        assertEquals("actor-1",page.roots.single().buyer?.id)
        val reply=page.roots.single().replies.single();assertEquals("supplier",reply.author?.role);assertEquals("r1",reply.replyToId)
        assertNull(reviewArchivePage(body,ReviewChoices(3,true,true)))
        val bad=data.replace("\"replyToId\":\"r1\"","\"replyToId\":\"another\"")
        assertNull(reviewArchivePage(codec.decodeFromString(bad),selected))
        assertNull(reviewArchivePage(codec.decodeFromString(data.replace("\"hasMore\":false","\"hasMore\":true")),selected))
    }
    @Test fun onlyExistingSameOriginReviewMediaIsARequestableImage(){
        assertEquals("https://shop.fixture/uploads/review-media/a.png",storedReviewImage("https://shop.fixture","/uploads/review-media/a.png"))
        for(v in listOf("https://external.invalid/a.png","//external.invalid/uploads/review-media/a.png","file:///uploads/review-media/a.png","/uploads/review-media/../b","/uploads/review-media/%2E%2E","/private/account.png"))
            assertNull(storedReviewImage("https://shop.fixture",v))
    }
    @Test fun retrofitPreservesCanonicalProductAndRealNextCursorWithoutAReviewWrite()=runBlocking{
        val lines=mutableListOf<String>()
        ServerSocket(0,3,InetAddress.getByName("127.0.0.1")).use{server->
            val worker=thread(isDaemon=true){
                val wires=listOf("""{"success":true,"data":{"id":"actual","slug":"named","name":"Fabric"}}""",
                    data.replace("\"total\":1","\"total\":2").replace("\"hasMore\":false","\"hasMore\":true").replace("\"nextCursor\":null","\"nextCursor\":\"next-from-api\""),data)
                for(wire in wires)server.accept().use{sock->
                    val r=sock.getInputStream().bufferedReader();lines+=r.readLine();while(!r.readLine().isNullOrEmpty()){}
                    val b=wire.toByteArray();sock.getOutputStream().apply{write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n".toByteArray());write(b);flush()}
                }
            }
            val api=Retrofit.Builder().baseUrl("http://127.0.0.1:${server.localPort}/").addConverterFactory(codec.asConverterFactory("application/json".toMediaType())).build().create(NativeReviewArchiveApi::class.java)
            val p=verifiedReviewProduct("named",api.product("named").body()?.data)!!
            val first=reviewArchivePage(api.reviews(p.id!!,selected.params(null)).body(),selected)!!
            val second=reviewArchivePage(api.reviews(p.id!!,selected.params(first.next)).body(),selected)!!
            worker.join(3000);assertNull(second.next);assertEquals("GET /api/products/named HTTP/1.1",lines[0])
            assertTrue(lines[1].startsWith("GET /api/products/actual/reviews?"));assertFalse(lines[1].contains("cursor="))
            listOf("sortBy=newest","rating=5","verified=true","withMedia=true","cursor=next-from-api").forEach{assertTrue(lines[2].contains(it))}
        }
    }
}
