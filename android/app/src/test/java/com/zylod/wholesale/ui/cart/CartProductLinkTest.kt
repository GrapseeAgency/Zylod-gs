package com.zylod.wholesale.ui.cart
import org.junit.Assert.*
import org.junit.Test
class CartProductLinkTest {
    @Test fun exactSelectedOptionRoundTripsIncludingReservedCharacters(){
        assertEquals("productId=p%2B1&variantId=blue%20%26%20green",cartProductLink("p+1","blue & green"))
        assertEquals("productId=p",cartProductLink("p",null));assertEquals("productId=p",cartProductLink("p",""))
        assertNull(cartProductLink("","option"))
    }
}
