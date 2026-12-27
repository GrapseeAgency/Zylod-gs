package com.zylod.wholesale.ui.suppliercore

import com.zylod.wholesale.data.api.SupplierFormsCreatePayload
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class SupplierListingFormContractTest {
    private val json = Json { explicitNulls = false }
    private val form = SupplierFormsFormFields(name = "Exact listing fixture", categoryId = "disposable-category",
        description = "Actual purchase terms for safe fixture", unit = "pcs", bundleSize = "50", weightKg = "1.235",
        moq = "2", maxOrderQty = "5.25", basePrice = "120.50", stockQuantity = "10.25", stockAlertThreshold = "0.25")
    private val valid = SupplierAddProductFormUiState(form = form,
        tierRows = listOf(SupplierFormsTierRow("2", "2.50", "100.25"), SupplierFormsTierRow("2.51", "", "95.00")),
        variantRows = listOf(SupplierFormsVariantRow("Quality", "Brown", "EXACT-QA", "3.25", "119.75")))

    @Test fun acceptedPurchaseTermsReachTheActualCanonicalJsonPayloadWithoutRounding() {
        assertTrue(validateSupplierListingForm(valid).isEmpty())
        val wire = json.encodeToString(SupplierFormsCreatePayload.serializer(), buildSupplierListingPayload(valid))
        val data = json.parseToJsonElement(wire).jsonObject
        assertEquals("pcs", data.getValue("unit").jsonPrimitive.content)
        assertEquals(0, data.getValue("images").jsonArray.size)
        val fields = mapOf("bundleSize" to 50.0, "weightKg" to 1.235, "moq" to 2.0,
            "maxOrderQty" to 5.25, "basePrice" to 120.5, "stockQuantity" to 3.25, "stockAlertThreshold" to .25)
        fields.forEach { (key, value) -> assertEquals(key, value, data.getValue(key).jsonPrimitive.double, 0.0) }
        val tier = data.getValue("priceTiers").jsonArray.first().jsonObject
        assertEquals(2.5, tier.getValue("maxQty").jsonPrimitive.double, 0.0)
        assertEquals(100.25, tier.getValue("pricePerUnit").jsonPrimitive.double, 0.0)
        val sku = data.getValue("variants").jsonArray.single().jsonObject
        assertEquals("EXACT-QA", sku.getValue("sku").jsonPrimitive.content)
        assertEquals(3.25, sku.getValue("stockQuantity").jsonPrimitive.double, 0.0)
        assertEquals(119.75, sku.getValue("priceOverride").jsonPrimitive.double, 0.0)
    }

    @Test fun everyExcessPrecisionInputProducesItsOwnInlineIssueAndCannotBuildPayload() {
        val bad = valid.copy(form = form.copy(bundleSize = "50.001", weightKg = "1.2351", moq = "2.001",
            maxOrderQty = "5.251", basePrice = "120.501", stockQuantity = "10.251", stockAlertThreshold = "0.251"),
            tierRows = listOf(SupplierFormsTierRow("2.001", "2.501", "100.251")),
            variantRows = listOf(SupplierFormsVariantRow("Quality", "Brown", "EXACT-QA", "3.251", "119.751")))
        val errors = validateSupplierListingForm(bad)
        val expected = setOf("bundleSize", "weightKg", "moq", "maxOrderQty", "basePrice",
            "stockAlertThreshold", "priceTiers.0.minQty", "priceTiers.0.maxQty", "priceTiers.0.pricePerUnit",
            "variants.0.stockQuantity", "variants.0.priceOverride")
        assertEquals(expected, errors.keys)
        errors.forEach { (key, message) -> assertTrue("$key: $message", message.contains(if (key == "weightKg") "3 decimal" else "2 decimal")) }
        assertThrows(IllegalArgumentException::class.java) { buildSupplierListingPayload(bad) }
        val plainBad = valid.copy(variantRows = emptyList(), form = form.copy(stockQuantity = "10.251"))
        assertTrue(validateSupplierListingForm(plainBad).getValue("stockQuantity").contains("2 decimal"))
        assertThrows(IllegalArgumentException::class.java) { buildSupplierListingPayload(plainBad) }
    }

    @Test fun fractionalPurchaseUnitAndTrailingZerosAreExactAndBlankOptionalsStayAbsent() {
        val plain = SupplierAddProductFormUiState(form = form.copy(unit = "kg", bundleSize = "", weightKg = "",
            moq = "০.২৫০", maxOrderQty = "", basePrice = "100.00", stockQuantity = "0.6000", stockAlertThreshold = ""))
        assertTrue(validateSupplierListingForm(plain).isEmpty())
        val wire = json.parseToJsonElement(json.encodeToString(SupplierFormsCreatePayload.serializer(), buildSupplierListingPayload(plain))).jsonObject
        assertEquals(.25, wire.getValue("moq").jsonPrimitive.double, 0.0)
        assertEquals(.6, wire.getValue("stockQuantity").jsonPrimitive.double, 0.0)
        for (key in listOf("bundleSize", "weightKg", "maxOrderQty", "stockAlertThreshold")) assertFalse(key, wire.containsKey(key))
        assertTrue(wire.getValue("images").jsonArray.isEmpty())
        assertTrue(wire.getValue("priceTiers").jsonArray.isEmpty())
        val explicitPlain = plain.copy(form = plain.form.copy(bundleSize = "1.00"))
        assertTrue(validateSupplierListingForm(explicitPlain).isEmpty())
        assertEquals(1.0, buildSupplierListingPayload(explicitPlain).bundleSize!!, 0.0)
    }

    @Test fun minimumPackCapAndOrderLimitAreNotSilentlyNormalized() {
        assertTrue(validateSupplierListingForm(valid.copy(form = form.copy(bundleSize = "0.99"))).containsKey("bundleSize"))
        assertTrue(validateSupplierListingForm(valid.copy(form = form.copy(bundleSize = "100000.01"))).containsKey("bundleSize"))
        assertTrue(validateSupplierListingForm(valid.copy(form = form.copy(weightKg = "100000.001"))).containsKey("weightKg"))
        assertTrue(validateSupplierListingForm(valid.copy(form = form.copy(maxOrderQty = "1.99"))).containsKey("maxOrderQty"))
        val exact = valid.copy(form = form.copy(maxOrderQty = "2.00"))
        assertTrue(validateSupplierListingForm(exact).isEmpty())
    }

    @Test fun invalidNonFiniteAndUnrepresentableValuesCannotBecomeAnotherWireAmount() {
        for (raw in listOf("NaN", "Infinity", "-Infinity", "100e2147483647", "90071992547409.93", "1.234")) {
            val bad = valid.copy(variantRows = emptyList(), form = form.copy(stockQuantity = raw))
            assertTrue(raw, validateSupplierListingForm(bad).containsKey("stockQuantity"))
            assertThrows(IllegalArgumentException::class.java) { buildSupplierListingPayload(bad) }
        }
        val noStock = valid.copy(variantRows = emptyList(), form = form.copy(stockQuantity = "0"))
        assertTrue(validateSupplierListingForm(noStock).isEmpty())
        assertEquals(0.0, buildSupplierListingPayload(noStock).stockQuantity, 0.0)
    }

    @Test fun actualVariantStockDerivesParentTotalWithoutBinaryRoundingOrStaleDirectStock() {
        val rows = listOf(SupplierFormsVariantRow("Color", "Red", "RED", "0.1"),
            SupplierFormsVariantRow("Color", "Blue", "BLUE", "0.2"))
        val aggregate = valid.copy(variantRows = rows, form = form.copy(stockQuantity = "99.99"))
        assertTrue(supplierListingHasVariants(rows))
        assertEquals(.3, supplierListingVariantStockTotal(rows)!!, 0.0)
        assertTrue(validateSupplierListingForm(aggregate).isEmpty())
        assertEquals(.3, buildSupplierListingPayload(aggregate).stockQuantity, 0.0)
        val tooLarge = aggregate.copy(variantRows = listOf(rows[0].copy(stockQuantity = "90071992547409"), rows[1].copy(stockQuantity = "100")))
        assertTrue(validateSupplierListingForm(tooLarge).containsKey("stockQuantity"))
        assertThrows(IllegalArgumentException::class.java) { buildSupplierListingPayload(tooLarge) }
        assertEquals(99.99, buildSupplierListingPayload(aggregate.copy(variantRows = emptyList())).stockQuantity, 0.0)
    }

    @Test fun explicitTierOrVariantTermsNeedCompleteIdentityInsteadOfBeingDropped() {
        val partial = valid.copy(tierRows = listOf(SupplierFormsTierRow(maxQty = "3.25")),
            variantRows = listOf(SupplierFormsVariantRow(priceOverride = "120.25")))
        val errors = validateSupplierListingForm(partial)
        assertTrue(errors.keys.containsAll(listOf("priceTiers.0.minQty", "priceTiers.0.pricePerUnit",
            "variants.0.variantName", "variants.0.variantValue", "variants.0.stockQuantity")))
        assertThrows(IllegalArgumentException::class.java) { buildSupplierListingPayload(partial) }
    }
}
