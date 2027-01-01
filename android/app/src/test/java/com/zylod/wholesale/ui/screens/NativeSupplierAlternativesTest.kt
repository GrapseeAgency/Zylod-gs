package com.zylod.wholesale.ui.screens

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.*
import org.junit.Test

class NativeSupplierAlternativesTest {
    @Test fun supplierProfileIdAndProductOwnerMustMatch() {
        val supplier=PublicSupplierProfile("supplier-profile","Synthetic",accountStatus="active")
        assertEquals(supplier,exactActiveSupplier(supplier,"supplier-profile"))
        assertNull(exactActiveSupplier(supplier,"user-id"))
        assertNull(exactActiveSupplier(supplier.copy(accountStatus="suspended"),"supplier-profile"))
        val stamped=supplier.copy(accountStatus=null,publicShopEligibility="active_supplier_profile")
        assertEquals(stamped,exactActiveSupplier(stamped,"supplier-profile"))
        assertNull(exactActiveSupplier(stamped,"user-id"))
        assertNull(exactActiveSupplier(stamped.copy(accountStatus="suspended"),"supplier-profile"))
        assertNull(exactActiveSupplier(stamped.copy(publicShopEligibility=null),"supplier-profile"))
        assertNull(exactActiveSupplier(supplier.copy(publicShopEligibility="unknown"),"supplier-profile"))
        val raw=Json.decodeFromString<JsonObject>("""{"id":"p","name":"Synthetic product","currency":"BDT","unit":"pcs","moq":2,"stockQuantity":10,"basePrice":90,"bundleSize":12,"priceTiers":[{"minQty":2,"maxQty":4,"pricePerUnit":74.5}],"variants":[],"supplier":{"id":"supplier-profile","companyName":"Synthetic"}}""")
        assertEquals(74.5,exactSupplierProduct(raw,"supplier-profile")?.offer?.price)
        assertNull(exactSupplierProduct(raw,"foreign-profile"))
        assertTrue(knownSupplierFacet(SupplierCategoryFacet("category-id","same-slug","Parent › Category",2)))
        assertFalse(knownSupplierFacet(SupplierCategoryFacet("category-id","same-slug","Parent › Category",0)))
    }
    @Test fun alternativesExcludeSourceAndValidateActualPurchaseBasis() {
        val source=SimilarSource("p","Synthetic","cat","BDT","pcs",12.0,2.0,basisKnown=true)
        val row=SimilarListing("q","Alternative","BDT","pcs",12.0,2.0,false,"same_unit_pack_currency",SimilarPurchaseTerms(true,74.5,74.5),SimilarCategory(id="cat"))
        val page=SimilarWindow(source,listOf(row),2,1,1,false)
        assertEquals(page,exactSimilarWindow(page,"p",true,null))
        assertNull(exactSimilarWindow(page.copy(similarProducts=listOf(row.copy(id="p"))),"p",true,null))
        assertNull(exactSimilarWindow(page.copy(similarProducts=listOf(row.copy(category=SimilarCategory(id="other")))),"p",true,null))
        assertNull(exactSimilarWindow(page.copy(similarProducts=listOf(row.copy(basisMatch="different_unit_pack_currency"))),"p",true,null))
        assertEquals(74.5 to 74.5,similarPrice(row))
        assertNull(similarPrice(row.copy(currency="USD")))
        assertNull(similarPrice(row.copy(bundleSize=0.5)))
    }
}
