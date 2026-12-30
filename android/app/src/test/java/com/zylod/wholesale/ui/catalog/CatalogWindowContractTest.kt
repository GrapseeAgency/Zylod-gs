package com.zylod.wholesale.ui.catalog

import com.zylod.wholesale.data.api.*
import com.zylod.wholesale.ui.theme.ZylodLanguage
import org.junit.Assert.*
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import kotlinx.serialization.json.Json
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import java.net.ServerSocket
import java.net.InetAddress
import kotlin.concurrent.thread

class CatalogWindowContractTest {
    @Test fun queryPreservesActualScopeAndNeverTurnsIdIntoSlug(){
        val q=parseCatalogQuery("categoryId=actual-node&search=পোলো+শার্ট&sortBy=name&sortOrder=asc&limit=৩&page=২&maxMoq=০.২৫",true)
        assertTrue(q.valid);assertNull(q.category)
        assertEquals("actual-node",q.wire(2)["categoryId"]);assertNull(q.wire(2)["category"])
        assertEquals("পোলো শার্ট",q.search);assertEquals("0.25",q.wire(2)["moq"])
        assertEquals(q.wire(2),parseCatalogQuery(q.route(),true).wire(2))
        for(v in listOf(q.copy(categoryId="other"),q.copy(sortOrder="desc"),q.copy(maxMoq="2"),q.copy(startPage=1),q.copy(limit=20),q.copy(supplier="vendor")))
            if(v!=q)assertNotEquals(q.cacheKey("local"),v.cacheKey("local"))
    }
    @Test fun invalidPriceMoqSortLimitAndConflictingAliasesCannotFetch(){
        fun check(raw:String,i:CatalogFilterIssue){val q=parseCatalogQuery(raw,false);assertEquals(i,catalogFilterIssue(q));assertFalse(q.valid)}
        check("minPrice=১১&maxPrice=১০",CatalogFilterIssue.Price)
        check("maxPrice=২,৫",CatalogFilterIssue.Price)
        check("minPrice=-1",CatalogFilterIssue.Price)
        check("moq=0",CatalogFilterIssue.Quantity)
        check("sortBy=unknown",CatalogFilterIssue.Sort)
        check("sortOrder=descending",CatalogFilterIssue.Sort)
        check("limit=১০১",CatalogFilterIssue.Page)
        check("page=1.5",CatalogFilterIssue.Page)
        check("category=a&categorySlug=b",CatalogFilterIssue.Parameters)
        check("supplierId=a&supplierId=b",CatalogFilterIssue.Parameters)
        check("search=%",CatalogFilterIssue.Parameters)
        assertEquals(CatalogFilterIssue.Category,catalogFilterIssue(parseCatalogQuery("brand=Apple",true)))
    }
    @Test fun bengaliCardsRetainOriginalPackAndUnavailableScalarIsNotAQuote(){
        val base=ProductDto("id","Lot",basePrice=74.5,currency="BDT",unit="pcs",moq=2.0,bundleSize=12.0,stockQuantity=4.0,priceTiers=emptyList(),variants=emptyList())
        val r=browseCardTerms(base,ZylodLanguage.Bengali)
        assertEquals("৳৭৪.৫০ / বান্ডিল",r.priceLabel);assertEquals("ন্যূনতম ২ বান্ডিল",r.minimumLabel);assertEquals("প্রতি বান্ডিলে ১২ পিস",r.packageLabel)
        assertNull(browseCardTerms(base.copy(bundleSize=.5),ZylodLanguage.Bengali).priceLabel)
        assertNull(browseCardTerms(base.copy(currency="USD"),ZylodLanguage.Bengali).priceLabel)
    }
    @Test fun retrofitRealWirePreservesSortedPageAndExactFilteredScope()=runBlocking{
        val q=parseCatalogQuery("categoryId=stable-2&search=cloth&sortBy=name&sortOrder=asc&limit=১&moq=০.২৫",true)
        val lines=mutableListOf<String>()
        ServerSocket(0,2,InetAddress.getByName("127.0.0.1")).use{server->
            val worker=thread(isDaemon=true){for(p in 1..2)server.accept().use{socket->
                val rd=socket.getInputStream().bufferedReader();lines+=rd.readLine();while(!rd.readLine().isNullOrEmpty()){}
                val b="""{"success":true,"data":[{"id":"row-$p","name":"Cloth $p","basePrice":10}],"pagination":{"page":$p,"limit":1,"total":2,"totalPages":2}}""".toByteArray()
                socket.getOutputStream().apply{write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n".toByteArray());write(b);flush()}
            }}
            val api=Retrofit.Builder().baseUrl("http://127.0.0.1:${server.localPort}/")
                .addConverterFactory(Json{ignoreUnknownKeys=true}.asConverterFactory("application/json".toMediaType())).build().create(CatalogWindowApi::class.java)
            val rows=(1..2).map{p->val r=api.products(q.wire(p));assertEquals(p,r.pagination?.page);r.data!!.single().id}
            worker.join(3000);assertEquals(listOf("row-1","row-2"),rows)
            lines.forEachIndexed{i,v->assertTrue(v.startsWith("GET /api/products?"));listOf("categoryId=stable-2","search=cloth","sortBy=name","sortOrder=asc","limit=1","moq=0.25","page="+(i+1)).forEach{assertTrue(it,v.contains(it))}}
        }
    }
}
