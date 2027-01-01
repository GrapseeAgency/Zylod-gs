package com.zylod.wholesale.ui.seller

import org.junit.Assert.*
import org.junit.Test
import java.net.URI

class SellerRouteQueryTest {
    @Test fun noSelectorHasNoQueryAtAll(){
        for(s in listOf("","?"))assertNull(URI(sellerRouteUri(s)).rawQuery)
    }
    @Test fun rawSelectorNeverSilentlyReencodedDeduplicatedOrRewritten(){
        for(q in listOf("view=specs","id=one&id=two","q=BLUE%26WHITE","unknown=x"))
            assertEquals(q,URI(sellerRouteUri("?"+q)).rawQuery)
    }
}
