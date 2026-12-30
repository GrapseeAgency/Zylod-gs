package com.zylod.wholesale.ui.compare

import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.*
import org.junit.Test

class NativeCompareContractTest {
    private val row=NativeCompareProductDto(
        id="fixture-bundle",name="Bundle",basePrice=120.0,currency="BDT",unit="pcs",bundleSize=12.0,
        moq=2.0,stockQuantity=10.0,priceTiers=listOf(PriceTierDto(minQty=2.0,maxQty=5.0,pricePerUnit=74.5)),
        variants=emptyList(),requiresVariant=false,purchaseTerms=NativeCompareTermsDto(true,74.5,74.5,149.0),
    )
    @Test fun recordedUnitMoqAndPriceComparedWithoutMixedBasisRanking() {
        val first=nativeCompareProjection(row,null)
        assertEquals(74.5,first.minPrice!!,0.0)
        assertEquals("bundle",first.offer.orderUnit)
        assertEquals("12",first.offer.packQuantity)
        assertEquals(2.0,first.moq!!,0.0)
        assertTrue(compareLikeForLike(listOf(first,first)))
        assertFalse(compareLikeForLike(listOf(first,nativeCompareProjection(row.copy(unit="kg",bundleSize=null),null))))
        assertFalse(compareLikeForLike(listOf(first,nativeCompareProjection(row.copy(moq=3.0),null))))
        assertNull(nativeCompareProjection(row.copy(purchaseTerms=null),null).minPrice)
        assertNull(nativeCompareProjection(row.copy(purchaseTerms=NativeCompareTermsDto(true,90.0,90.0)),null).minPrice)
    }
    @Test fun actualVariantOptionAndOrderedMissingColumns() {
        val variants=listOf(
            ProductVariantDto("a","Grade","A",4.0,74.5,JsonPrimitive("FIXTURE-A")),
            ProductVariantDto("b","Grade","B",5.0,49.5,JsonPrimitive("FIXTURE-B")),
        )
        val listing=row.copy(variants=variants,requiresVariant=true,purchaseTerms=NativeCompareTermsDto(true,49.5,74.5))
        val selected=nativeCompareProjection(listing,"a")
        assertEquals("a",selected.chosen!!.id)
        assertEquals(74.5,selected.minPrice!!,0.0)
        assertEquals(74.5,selected.maxPrice!!,0.0)
        val all=nativeCompareProjection(listing,null)
        assertEquals(49.5,all.minPrice!!,0.0);assertEquals(74.5,all.maxPrice!!,0.0)
        assertNull(nativeCompareProjection(listing,"not-recorded").minPrice)
        assertNull(nativeCompareProjection(listing.copy(variants=variants.map{it.copy(stockQuantity=1.0)}),null).minPrice)
        val second=row.copy(id="second")
        assertEquals(listOf(row,null,second),compareOrderedRows(listOf(row.id,"missing",second.id),listOf(second,row)))
        assertEquals(mapOf(row.id to "a"),compareVariants(row.id+":a,missing:b",listOf(row.id)))
    }
}
