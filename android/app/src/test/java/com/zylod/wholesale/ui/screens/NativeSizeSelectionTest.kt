package com.zylod.wholesale.ui.screens

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.*
import org.junit.Test

class NativeSizeSelectionTest {
    private val m=ProductVariantDto("m","Size","M",3.0,skuWire=JsonPrimitive("SIZE-M"))
    private val l=ProductVariantDto("l","Size","L",1.0,skuWire=JsonPrimitive("SIZE-L"))
    private val product=ProductDetailDto("p","Textile",stockQuantity=6.0,moq=2.0,
        variants=listOf(m,l,ProductVariantDto("red","Colour","Red",9.0,skuWire=JsonPrimitive("RED"))),
        category=PdpCategoryDto("cat","Garments","garments"))
    @Test fun exactSizeOptionsDoNotSubstituteColourOrLowerStock() {
        assertEquals(listOf("m","l"),actualSizeOptions(product).map{it.id})
        assertTrue(sizeSelectable(product,m))
        assertFalse(sizeSelectable(product,l))
        assertFalse(sizeSelectable(product.copy(stockQuantity=1.0),m))
        assertFalse(sizeSelectable(product.copy(isApproved=false),m))
    }
    @Test fun genericFallbackNeverActsAsProductChart() {
        val reference=CategorySizeReference("Garment","cm")
        assertEquals(reference,matchedSizeReference(product,CategorySizeData(reference,"garments")))
        assertNull(matchedSizeReference(product,CategorySizeData(reference,"garments","Fallback")))
        assertNull(matchedSizeReference(product,CategorySizeData(reference,"footwear")))
        assertNull(matchedSizeReference(product,CategorySizeData(reference,null)))
    }
}
