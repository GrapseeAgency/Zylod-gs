package com.zylod.wholesale.ui.checkout

import com.zylod.wholesale.data.api.CartItemData
import com.zylod.wholesale.data.api.CheckoutShippingChoice
import com.zylod.wholesale.data.api.CheckoutPurchaseBasis
import com.zylod.wholesale.data.api.CheckoutVariantIdentity
import com.zylod.wholesale.data.api.ServerCartDto
import com.zylod.wholesale.data.api.AddressDto
import com.zylod.wholesale.data.api.toCartItemData
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test

class CheckoutContractTest {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false; coerceInputValues = true }
    private fun row(id: String = "line-a", supplier: String = "seller-a", quantity: Double = 0.26,
        price: Double = 120.0, weight: Double? = 0.141, variant: String? = "variant-a", bundle: Double? = null) =
        CartItemData(id = id, productId = "product-$id", productName = "Actual fixture $id", variantId = variant,
            variantName = variant?.let { "Grade" }, variantValue = variant?.let { "Natural" }, variantSku = variant?.let { "SKU-NATURAL" },
            variantIdentityAvailable = true, quantity = quantity, unitPrice = price, totalPrice = quantity * price, supplierId = supplier,
            weightKg = weight, bundleSize = bundle, unit = "kg")

    @Test fun exactMeasuredWeightDoesNotRoundToGramOrMultiplyPackContents() {
        assertEquals("0.03666", checkoutGroupExactWeight(listOf(row()))!!.toPlainString())
        assertEquals("0.423", checkoutGroupExactWeight(listOf(row(quantity = 1.0), row(id = "b", quantity = 2.0, bundle = 50.0)))!!.toPlainString())
        assertEquals("0.30875", checkoutGroupExactWeight(listOf(row(quantity = .25, weight = 1.235)))!!.toPlainString())
        for (bad in listOf(null, 0.0, -1.0, Double.NaN, Double.POSITIVE_INFINITY, .1411, 100000.001))
            assertNull(checkoutGroupExactWeight(listOf(row(weight = bad))))
        assertNull(checkoutGroupExactWeight(listOf(row(quantity = .261))))
        assertNull(checkoutGroupExactWeight(listOf(row(quantity = 2.0, weight = 100000.0))))
        assertNull(checkoutGroupExactWeight(listOf(row(), row(id = "unknown", weight = null))))
        assertNull(checkoutGroupExactWeight(emptyList()))
    }

    @Test fun quoteSubtotalBelongsToItsSupplierAndPreservesExactFractionalBdt() {
        val a = row()
        val b = row(id = "line-b", supplier = "seller-b", quantity = 2.0, price = 100.0, variant = null)
        assertEquals("31.2", checkoutGroupExactSubtotal(listOf(a))!!.toPlainString())
        assertEquals("200", checkoutGroupExactSubtotal(listOf(b))!!.toPlainString())
        assertEquals("231.2", checkoutGroupExactSubtotal(listOf(a, b))!!.toPlainString())
        assertEquals("31.135", checkoutGroupExactSubtotal(listOf(row(price = 119.75)))!!.toPlainString())
        assertEquals("0.87", checkoutGroupExactSubtotal(listOf(row(quantity = 3.0, price = .29)))!!.toPlainString())
        assertNull(checkoutGroupExactSubtotal(listOf(a.copy(pricingIssue = "Unavailable"))))
    }

    @Test fun explicitSelectionDoesNotBecomeWholeCartOnMalformedInput() {
        assertEquals(listOf("id-a", "id-b"), parseCheckoutSelection("cartItemIds=id-a%2Cid-b").ids)
        assertNull(parseCheckoutSelection("").ids)
        assertTrue(parseCheckoutSelection("recover=true").recoverOnly)
        for (bad in listOf("cartItemIds=", "cartItemIds=local-a", "cartItemIds=a,a", "cartItemIds=%ZZ", "cartItemIds=a&cartItemIds=b"))
            assertNotNull(bad, parseCheckoutSelection(bad).error)
    }

    @Test fun selectedRowsMustBeCurrentRealServerIdsAndCurrentAuthoritativePrices() {
        val cart = json.decodeFromString<ServerCartDto>("""{"suppliers":[{"supplierId":"seller-a","supplierName":"Supplier A","items":[
            {"id":"line-a","productId":"p-a","variantId":"v-a","quantity":0.26,"supplierId":"seller-a","product":{"id":"p-a","name":"Rice","weightKg":0.141,"unit":"kg","bundleSize":null},"variant":{"id":"v-a","productId":"p-a","variantName":"Grade","variantValue":"Natural","sku":"SKU-NATURAL"},"unitPrice":120,"totalPrice":31.2,"pricingIssue":null},
            {"id":"line-b","productId":"p-b","quantity":2,"supplierId":"seller-a","product":{"id":"p-b","name":"Pack","bundleSize":50,"unit":"pcs"},"unitPrice":100,"totalPrice":200,"pricingIssue":null},
            {"id":"line-legacy","productId":"p-c","quantity":1,"supplierId":"seller-a","product":{"id":"p-c","name":"Old","basePrice":100}}]}]}""")
        val chosen = checkoutServerSelection(cart, listOf("line-b", "line-a"))
        assertNull(chosen.error)
        assertEquals(listOf("line-b", "line-a"), chosen.items.map { it.id })
        assertEquals("v-a", chosen.items.last().variantId)
        assertEquals(.26, chosen.items.last().quantity, 0.0)
        assertNotNull(checkoutServerSelection(cart, listOf("missing")).error)
        assertNotNull(checkoutServerSelection(cart, listOf("line-a", "line-a")).error)
        assertNotNull(checkoutServerSelection(cart, listOf("line-legacy")).error)
        assertFalse(checkoutRowEligible(row(id="local-123")))
        assertNotEquals(checkoutCartFingerprint(chosen.items), checkoutCartFingerprint(chosen.items.map { it.copy(unitPrice = 1.0) }))
    }

    @Test fun exactSavedIntentContainsRealSelectedLineIdsAndPricePreconditionsNeverClientCharges() {
        val a = row()
        val b = row(id = "line-b", supplier = "seller-b", quantity = 2.0, price = 100.0, variant = null)
        val choice = CheckoutShippingChoice("seller-a", "actual-method", 21.25)
        val key = "f87df486-6bb7-44c0-9211-a88d42b6fc70"
        assertThrows(IllegalArgumentException::class.java) {
            buildCheckoutAttempt(json, listOf(a, b), "actual-address", "bank_transfer", null, listOf(choice), false, key)
        }
        val intent = buildCheckoutAttempt(json, listOf(a, b), "actual-address", "bank_transfer", null, listOf(choice), true, key)
        assertEquals(key, intent.key)
        val data = json.parseToJsonElement(intent.body).jsonObject
        assertEquals(listOf("line-a", "line-b"), data.getValue("cartItemIds").jsonArray.map { it.jsonPrimitive.content })
        assertTrue(data.getValue("acceptSeparateShipping").jsonPrimitive.boolean)
        assertEquals(21.25, data.getValue("shippingChoices").jsonArray.single().jsonObject.getValue("expectedPrice").jsonPrimitive.double, 0.0)
        assertEquals(.26, data.getValue("items").jsonArray.first().jsonObject.getValue("quantity").jsonPrimitive.double, 0.0)
        assertEquals(120.0, data.getValue("items").jsonArray.first().jsonObject.getValue("expectedUnitPrice").jsonPrimitive.double, 0.0)
        assertEquals(100.0, data.getValue("items").jsonArray.last().jsonObject.getValue("expectedUnitPrice").jsonPrimitive.double, 0.0)
        assertEquals("variant-a", data.getValue("items").jsonArray.first().jsonObject.getValue("variantId").jsonPrimitive.content)
        assertFalse(data.getValue("items").jsonArray.last().jsonObject.containsKey("variantId"))
        for (line in data.getValue("items").jsonArray) {
            assertFalse(line.jsonObject.containsKey("unitPrice"))
            assertFalse(line.jsonObject.containsKey("totalPrice"))
        }
        assertFalse(data.containsKey("shippingFee"))
        assertEquals(intent, json.decodeFromString<NativeCheckoutAttempt>(json.encodeToString(NativeCheckoutAttempt.serializer(), intent)))
        assertEquals(intent.body, buildCheckoutAttempt(json, listOf(a, b), "actual-address", "bank_transfer", null, listOf(choice), true, key).body)
    }

    @Test fun expectedUnitPriceUsesLegacyRecordedValueWithoutInventedRoundingAndOldBodyStillDecodes() {
        val legacy = row(price = 119.751)
        val attempt = buildCheckoutAttempt(json, listOf(legacy), "actual-address", "bank_transfer", null, emptyList(), true)
        val data = json.parseToJsonElement(attempt.body).jsonObject
        assertEquals(119.751, data.getValue("items").jsonArray.single().jsonObject.getValue("expectedUnitPrice").jsonPrimitive.double, 0.0)
        val old = """{"shippingAddressId":"a","paymentMethod":"bank_transfer","acceptSeparateShipping":true,"cartItemIds":["line-a"],"items":[{"productId":"p","quantity":0.26}]}"""
        val restored = json.decodeFromString<com.zylod.wholesale.data.api.CheckoutCreatePayload>(old)
        assertNull(restored.items.single().expectedUnitPrice)
        assertNull(restored.items.single().expectedPurchaseBasis)
        assertNull(restored.items.single().expectedVariantIdentity)
    }

    @Test fun newDurableIntentSendsExplicitPlainNullAndActualPackDigits() {
        val a = row().copy(unit = "kg")
        val b = row(id = "line-b", quantity = 2.0, bundle = 50.125).copy(unit = "pcs")
        val attempt = buildCheckoutAttempt(json, listOf(a,b), "actual-address", "bank_transfer", null, emptyList(), true)
        val wire = json.parseToJsonElement(attempt.body).jsonObject
        val lines = wire.getValue("items").jsonArray.map { it.jsonObject }
        val plain = lines.first().getValue("expectedPurchaseBasis").jsonObject
        assertEquals("kg", plain.getValue("unit").jsonPrimitive.content)
        assertEquals(JsonNull, plain.getValue("bundleSize"))
        val packed = lines.last().getValue("expectedPurchaseBasis").jsonObject
        assertEquals("pcs", packed.getValue("unit").jsonPrimitive.content)
        assertEquals(50.125, packed.getValue("bundleSize").jsonPrimitive.double, 0.0)
        assertFalse(wire.containsKey("couponCode"))
        assertFalse(wire.containsKey("shippingChoices"))
        assertEquals("bundle of 50.125 pcs", checkoutPurchaseBasisLabel(checkoutPurchaseBasis(b)))
        assertEquals(checkoutPurchaseBasis(a), checkoutPurchaseBasis(a.copy(bundleSize=1.0)))
    }

    @Test fun missingOrMeaninglessActualBasisNeverBecomesAnInventedPlainUnit() {
        fun cart(product: String): ServerCartDto = json.decodeFromString("""{"suppliers":[{"supplierId":"seller-a","items":[{"id":"line-a","productId":"p-a","quantity":2,"supplierId":"seller-a","product":$product,"unitPrice":100,"totalPrice":200}]}]}""")
        val known = checkoutServerSelection(cart("""{"id":"p-a","name":"Actual","unit":"pcs","bundleSize":null}"""), listOf("line-a"))
        assertNull(known.error)
        assertEquals(CheckoutPurchaseBasis("pcs",null), checkoutPurchaseBasis(known.items.single()))
        for (bad in listOf(
            """{"id":"p-a","name":"Actual","unit":"pcs"}""",
            """{"id":"p-a","name":"Actual","bundleSize":null}""",
            """{"id":"p-a","name":"Actual","unit":"   ","bundleSize":null}""",
            """{"id":"p-a","name":"Actual","unit":"pcs","bundleSize":0}""",
            """{"id":"p-a","name":"Actual","unit":"pcs","bundleSize":0.5}""",
            """{"id":"p-a","name":"Actual","unit":"pcs","bundleSize":-2}"""
        )) {
            val rawCart = cart(bad)
            val mapped = rawCart.suppliers.single().items.single().toCartItemData("Actual supplier")!!
            assertFalse(mapped.purchaseBasisAvailable)
            assertFalse(checkoutRowEligible(mapped))
            assertTrue(mapped.pricingIssue.orEmpty().contains("actual purchase unit or pack"))
            val blocked = checkoutServerSelection(rawCart, listOf("line-a"))
            assertNotNull(bad, blocked.error)
            assertTrue(blocked.items.single().pricingIssue.orEmpty().contains("actual purchase unit or pack"))
            assertThrows(IllegalArgumentException::class.java) {
                buildCheckoutAttempt(json, blocked.items, "a", "bank_transfer", null, emptyList(), true)
            }
        }
        assertEquals("Kg", checkoutPurchaseBasis("Kg", null)?.unit)
        assertEquals(" kg ", checkoutPurchaseBasis(" kg ", 1.0)?.unit)
    }

    @Test fun changedPackOrUnitRequiresExplicitNewReviewWithoutQuantityConversion() {
        val a = row(quantity=2.0, bundle=50.0).copy(unit="pcs")
        val b = a.copy(bundleSize=25.0)
        val message=checkoutChangedBasis(listOf(a),listOf(b)).orEmpty()
        assertTrue(message.contains("bundle of 50 pcs"))
        assertTrue(message.contains("bundle of 25 pcs"))
        assertEquals(2.0,b.quantity,0.0)
        assertNotEquals(checkoutCartFingerprint(listOf(a)),checkoutCartFingerprint(listOf(b)))
        assertNotNull(checkoutChangedBasis(listOf(a),listOf(a.copy(unit="kg"))))
        val plain=a.copy(bundleSize=null)
        assertNull(checkoutChangedBasis(listOf(plain),listOf(plain.copy(bundleSize=1.0))))
        assertEquals(checkoutCartFingerprint(listOf(plain)),checkoutCartFingerprint(listOf(plain.copy(bundleSize=1.0))))
        val rejected=json.decodeFromString<com.zylod.wholesale.data.api.CheckoutErrorDto>("""{"code":"PURCHASE_BASIS_CHANGED","expectedPurchaseBasis":{"unit":"pcs","bundleSize":50},"currentPurchaseBasis":{"unit":"pcs","bundleSize":25},"quantity":2}""")
        assertEquals(message,checkoutBasisReviewMessage(rejected.expectedPurchaseBasis,rejected.currentPurchaseBasis))
    }

    @Test fun actualOrderGateRequiresSeparateExplicitBasisAndShippingConsent() {
        val row = row(quantity=2.0,bundle=25.0,weight=null).copy(unit="pcs")
        val base = CheckoutUiState(authState=CheckoutAuthState.Allowed, items=listOf(row), cartLoading=false,
            intentLoading=false, addresses=listOf(AddressDto(id="actual-address",district="Dhaka")),
            selectedAddressId="actual-address", paymentMethod="bank_transfer", separateShippingAccepted=true)
        assertTrue(base.canPlaceOrder)
        val changed=base.copy(purchaseBasisReview="The purchase unit changed from 50 to 25 pieces.",purchaseBasisAccepted=false)
        assertFalse(changed.canPlaceOrder)
        assertTrue(changed.copy(purchaseBasisAccepted=true).canPlaceOrder)
        assertFalse(changed.copy(purchaseBasisAccepted=true,separateShippingAccepted=false).canPlaceOrder)
        assertFalse(changed.copy(purchaseBasisAccepted=true, cartError="Purchase unit unavailable").canPlaceOrder)
    }

    @Test fun variantSkuWireDistinguishesActualExplicitNullFromMissingAndMalformed() {
        fun cart(option: String): ServerCartDto = json.decodeFromString("""{"suppliers":[{"supplierId":"seller-a","items":[{"id":"line-a","productId":"p-a","variantId":"v-a","quantity":2,"supplierId":"seller-a","product":{"id":"p-a","name":"Actual","unit":"pcs","bundleSize":null},"variant":$option,"unitPrice":100,"totalPrice":200}]}]}""")
        val plainSku=cart("""{"id":"v-a","productId":"p-a","variantName":"Grade","variantValue":"Natural","sku":null}""")
        val known=checkoutServerSelection(plainSku,listOf("line-a")); assertNull(known.error)
        assertEquals(CheckoutVariantIdentity("Grade","Natural",null),checkoutVariantIdentity(known.items.single()))
        val attempt=buildCheckoutAttempt(json,known.items,"address","bank_transfer",null,emptyList(),true)
        val option=json.parseToJsonElement(attempt.body).jsonObject.getValue("items").jsonArray.single().jsonObject.getValue("expectedVariantIdentity").jsonObject
        assertEquals(JsonNull,option.getValue("sku"))
        val exactSku=checkoutServerSelection(cart("""{"id":"v-a","productId":"p-a","variantName":" Grade ","variantValue":"Natural","sku":"  SKU-A  "}"""),listOf("line-a"))
        assertEquals(CheckoutVariantIdentity(" Grade ","Natural","SKU-A"),checkoutVariantIdentity(exactSku.items.single()))
        for (bad in listOf(
            "null",
            """{"id":"v-a","productId":"p-a","variantName":"Grade","variantValue":"Natural"}""",
            """{"id":"v-a","productId":"p-a","variantName":"Grade","variantValue":"Natural","sku":42}""",
            """{"id":"different","productId":"p-a","variantName":"Grade","variantValue":"Natural","sku":null}""",
            """{"id":"v-a","productId":"other","variantName":"Grade","variantValue":"Natural","sku":null}""",
            """{"id":"v-a","productId":"p-a","variantName":"","variantValue":"Natural","sku":null}"""
        )) {
            val raw=cart(bad)
            val mapped=raw.suppliers.single().items.single().toCartItemData("Actual supplier")!!
            assertFalse(mapped.variantIdentityAvailable)
            assertFalse(checkoutRowEligible(mapped))
            assertTrue(mapped.pricingIssue.orEmpty().contains("actual selected option or SKU"))
            assertNotNull(checkoutServerSelection(raw,listOf("line-a")).error)
        }
        val base=row(variant=null)
        val baseWire=json.parseToJsonElement(buildCheckoutAttempt(json,listOf(base),"address","bank_transfer",null,emptyList(),true).body).jsonObject.getValue("items").jsonArray.single().jsonObject
        assertFalse(baseWire.containsKey("expectedVariantIdentity"))
        val oldCart=json.decodeFromString<CartItemData>("""{"id":"old","productId":"p-a","productName":"Old","supplierId":"seller-a","variantId":"v-a"}""")
        assertFalse(oldCart.variantIdentityAvailable)
    }

    @Test fun exactChangedVariantIdentityRequiresOwnReviewWithoutChangingSkuIdQuantityOrPrice() {
        val a=row(quantity=.26,price=120.0)
        val b=a.copy(variantValue="Revised",variantSku="SKU-REVISED")
        val message=checkoutChangedVariantIdentity(listOf(a),listOf(b)).orEmpty()
        assertTrue(message.contains("Grade: Natural (SKU SKU-NATURAL)"))
        assertTrue(message.contains("Grade: Revised (SKU SKU-REVISED)"))
        assertEquals(a.variantId,b.variantId); assertEquals(.26,b.quantity,0.0); assertEquals(120.0,b.unitPrice,0.0)
        assertNotEquals(checkoutCartFingerprint(listOf(a)),checkoutCartFingerprint(listOf(b)))
        assertNull(checkoutChangedVariantIdentity(listOf(a),listOf(a.copy(variantSku=" \uFEFFSKU-NATURAL "))))
        val rejection=json.decodeFromString<com.zylod.wholesale.data.api.CheckoutErrorDto>("""{"code":"VARIANT_IDENTITY_CHANGED","expectedVariantIdentity":{"variantName":"Grade","variantValue":"Natural","sku":"SKU-NATURAL"},"currentVariantIdentity":{"variantName":"Grade","variantValue":"Revised","sku":"SKU-REVISED"}}""")
        assertEquals(message,checkoutVariantReviewMessage(rejection.expectedVariantIdentity,rejection.currentVariantIdentity))
        val state=CheckoutUiState(authState=CheckoutAuthState.Allowed,items=listOf(b.copy(weightKg=null)),cartLoading=false,intentLoading=false,
            addresses=listOf(AddressDto(id="a",district="Dhaka")),selectedAddressId="a",paymentMethod="bank_transfer",separateShippingAccepted=true,
            variantIdentityReview=message,variantIdentityAccepted=false)
        assertFalse(state.canPlaceOrder)
        assertTrue(state.copy(variantIdentityAccepted=true).canPlaceOrder)
        assertFalse(state.copy(variantIdentityAccepted=true,separateShippingAccepted=false).canPlaceOrder)
        assertFalse(state.copy(variantIdentityAccepted=true,purchaseBasisReview="Changed pack",purchaseBasisAccepted=false).canPlaceOrder)
    }

    @Test fun pendingAttemptDoesNotCrossBuyerOrServerAndAmbiguousResponsesKeepIt() {
        val scope = checkoutAttemptScope("https://zylod.com", "buyer-a")
        assertEquals(scope, checkoutAttemptScope("https://zylod.com/", "buyer-a"))
        assertNotEquals(scope, checkoutAttemptScope("https://zylod.com", "buyer-b"))
        assertNotEquals(scope, checkoutAttemptScope("https://other.example", "buyer-a"))
        for (status in listOf(200, 201, 401, 408, 425, 429, 499, 500, 503)) assertFalse(checkoutDefinitiveRejection(status, "Actual response"))
        for (status in listOf(400, 402, 403, 404, 409, 422)) assertTrue(checkoutDefinitiveRejection(status, "Actual checkout rejection"))
        assertFalse(checkoutDefinitiveRejection(400, null))
        assertFalse(checkoutDefinitiveRejection(409, ""))
        assertFalse(checkoutDefinitiveRejection(409, "This checkout retry key belongs to a different order intent."))
        assertTrue(checkoutDefinitiveRejection(409, "Shipping quote changed. Choose again."))
        assertTrue(sameCheckoutQuotePrice(21.25, 21.25))
        assertTrue(sameCheckoutQuotePrice(0.0, 0.0))
        assertFalse(sameCheckoutQuotePrice(21.25, 21.26))
        assertFalse(validCheckoutQuotePrice(21.251))
        assertFalse(validCheckoutQuotePrice(null))
    }
}
