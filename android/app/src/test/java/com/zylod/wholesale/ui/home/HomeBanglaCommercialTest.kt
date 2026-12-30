package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.ProductDto
import com.zylod.wholesale.ui.theme.ZylodLanguage.*
import org.junit.Assert.*
import org.junit.Test

class HomeBanglaCommercialTest {
    private val product = ProductDto(id="fixture",name="Exact goods",unit="kg",basePrice=149.05,moq=2.25,stockQuantity=100.0,priceTiers=emptyList(),variants=emptyList(),currency="BDT")
    @Test fun preservedBundleBasisIsNotAClaimAboutOneKg() {
        val offer=homeOffer(product.copy(bundleSize=1.125))
        val bn=homeCommercialText(offer,Bengali)
        assertEquals("৳১৪৯.০৫",bn.price);assertEquals("বান্ডিল",bn.each)
        assertEquals("ন্যূনতম ২.২৫ বান্ডিল",bn.minimum);assertEquals("প্রতি বান্ডিলে ১.১২৫ কেজি",bn.contents)
        assertEquals("MOQ: 2.25 bundles",homeCommercialText(offer,English).minimum)
    }
    @Test fun malformedStoredBasisCannotBecomePlainUnitPrice() {
        for(p in listOf(product.copy(bundleSize=0.5),product.copy(unit=""),product.copy(unit=null))) {
            val bn=homeCommercialText(homeOffer(p),Bengali)
            assertEquals("দাম দেখুন",bn.price);assertNull(bn.each);assertNull(bn.minimum);assertNull(bn.contents)
        }
    }
    @Test fun digitsAreDisplayOnlyAndForeignCurrencyIsNeverConverted() {
        assertEquals("১২,৩৪,৫৬৭.০৫",homeNumber(1234567.05,Bengali))
        assertEquals("1,234,567.05",homeNumber(1234567.05,English))
        assertEquals("USD ১৪৯.০৫",homeCommercialText(homeOffer(product.copy(currency="USD")),Bengali).price)
        assertEquals("cradle",homeUnit("cradle",Bengali))
    }
}
