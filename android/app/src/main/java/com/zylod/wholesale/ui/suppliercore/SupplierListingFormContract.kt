package com.zylod.wholesale.ui.suppliercore

import com.zylod.wholesale.data.api.SupplierFormsCreatePayload
import com.zylod.wholesale.data.api.SupplierFormsImagePayload
import com.zylod.wholesale.data.api.SupplierFormsTierPayload
import com.zylod.wholesale.data.api.SupplierFormsVariantPayload
import com.zylod.wholesale.data.api.normalizedQuantityInput
import java.math.BigDecimal

/**
 * Client-side mirror of productPayloadSchema. Field rules run first (Zod
 * refinements only execute when the base parse is clean), then the tier
 * superRefine block with the contract's verbatim messages. Returns the
 * issue map in wire-field order — the FIRST entry is the banner error.
 */
internal fun validateSupplierListingForm(s: SupplierAddProductFormUiState): LinkedHashMap<String, String> {
    val form = s.form
    val issues = LinkedHashMap<String, String>()

    val name = form.name.trim()
    if (name.isEmpty()) {
        issues["name"] = "Product name is required"
    } else if (name.length > 200) {
        issues["name"] = "Product name must be 200 characters or fewer"
    }

    if (form.categoryId.isBlank()) issues["categoryId"] = "Category is required"

    val description = form.description.trim()
    if (description.isEmpty()) {
        issues["description"] = "Description is required"
    } else if (description.length > 10000) {
        issues["description"] = "Description must be 10,000 characters or fewer"
    }

    if (form.brand.trim().length > 100) issues["brand"] = "Brand must be 100 characters or fewer"
    if (form.sku.trim().length > 100) issues["sku"] = "SKU must be 100 characters or fewer"

    // unit is fixed by the dropdown — always one of the 7 contract values.

    when (val bundle = parseOptionalPositive(form.bundleSize, scale = 2)) {
        is SupplierFormsNum.NonPositive -> issues["bundleSize"] = "Bundle size must be at least 1, or leave empty for plain units"
        is SupplierFormsNum.Garbage -> issues["bundleSize"] = "Bundle size must be a valid number"
        is SupplierFormsNum.Inexact -> issues["bundleSize"] = bundle.message("Bundle size")
        is SupplierFormsNum.Value -> when {
            bundle.n < 1.0 -> issues["bundleSize"] = "Bundle size must be at least 1, or leave empty for plain units"
            bundle.n > 100000.0 -> issues["bundleSize"] = "Bundle size cannot exceed 100,000"
        }
        SupplierFormsNum.Empty -> Unit
    }

    when (val weight = parseOptionalPositive(form.weightKg, scale = 3)) {
        is SupplierFormsNum.NonPositive -> issues["weightKg"] = "Weight must be greater than 0"
        is SupplierFormsNum.Garbage -> issues["weightKg"] = "Weight must be a valid number"
        is SupplierFormsNum.Inexact -> issues["weightKg"] = weight.message("Weight")
        is SupplierFormsNum.Value -> if (weight.n > 100000.0) {
            issues["weightKg"] = "Weight cannot exceed 100,000 kg"
        }
        SupplierFormsNum.Empty -> Unit
    }

    when (val moq = parseRequiredPositive(form.moq)) {
        SupplierFormsNum.Empty, is SupplierFormsNum.NonPositive ->
            issues["moq"] = "MOQ must be greater than 0"
        is SupplierFormsNum.Garbage -> issues["moq"] = "MOQ must be a valid number"
        is SupplierFormsNum.Inexact -> issues["moq"] = moq.message("MOQ")
        is SupplierFormsNum.Value -> Unit
    }

    when (val max = parseOptionalPositive(form.maxOrderQty, scale = 2)) {
        is SupplierFormsNum.NonPositive -> issues["maxOrderQty"] = "Max order quantity must be greater than 0"
        is SupplierFormsNum.Garbage -> issues["maxOrderQty"] = "Max order quantity must be a valid number"
        is SupplierFormsNum.Inexact -> issues["maxOrderQty"] = max.message("Max order quantity")
        is SupplierFormsNum.Value -> {
            val moq = parseRequiredPositive(form.moq) as? SupplierFormsNum.Value
            if (moq != null && max.n < moq.n) issues["maxOrderQty"] = "Max order quantity cannot be below MOQ"
        }
        SupplierFormsNum.Empty -> Unit
    }

    when (val price = parseRequiredPositive(form.basePrice)) {
        SupplierFormsNum.Empty, is SupplierFormsNum.NonPositive ->
            issues["basePrice"] = "Base price must be greater than 0"
        is SupplierFormsNum.Garbage -> issues["basePrice"] = "Base price must be a valid number"
        is SupplierFormsNum.Inexact -> issues["basePrice"] = price.message("Base price")
        is SupplierFormsNum.Value -> Unit
    }

    val hasVariants = supplierListingHasVariants(s.variantRows)
    if (!hasVariants) {
        when (val stock = parseOptionalAny(form.stockQuantity)) {
            SupplierFormsNum.Empty -> issues["stockQuantity"] = "Stock quantity is required"
            is SupplierFormsNum.Garbage -> issues["stockQuantity"] = "Stock quantity must be a valid number"
            is SupplierFormsNum.Inexact -> issues["stockQuantity"] = stock.message("Stock quantity")
            // parseOptionalAny never answers NonPositive — listed for sealed exhaustiveness.
            SupplierFormsNum.NonPositive -> issues["stockQuantity"] = "Stock cannot be negative"
            is SupplierFormsNum.Value -> if (stock.n < 0.0) issues["stockQuantity"] = "Stock cannot be negative"
        }
    }

    when (val alert = parseOptionalAny(form.stockAlertThreshold)) {
        is SupplierFormsNum.Garbage ->
            issues["stockAlertThreshold"] = "Low-stock threshold must be a valid number"
        is SupplierFormsNum.Inexact -> issues["stockAlertThreshold"] = alert.message("Low-stock threshold")
        // parseOptionalAny never answers NonPositive — listed for sealed exhaustiveness.
        SupplierFormsNum.NonPositive ->
            issues["stockAlertThreshold"] = "Low-stock threshold cannot be negative"
        is SupplierFormsNum.Value -> if (alert.n < 0.0) {
            issues["stockAlertThreshold"] = "Low-stock threshold cannot be negative"
        }
        SupplierFormsNum.Empty -> Unit
    }

    // A blank variant template is optional. Any declared variant terms need
    // an actual identity; never discard a typed price or stock quantity.
    // Issues use the FORM row index to pin them to the real input.
    s.variantRows.forEachIndexed { formIndex, row ->
        if (!row.hasDeclaredTerms()) return@forEachIndexed
        if (row.variantName.isBlank()) issues["variants.$formIndex.variantName"] = "Variant name is required when specifying variant terms"
        if (row.variantValue.isBlank()) issues["variants.$formIndex.variantValue"] = "Variant value is required when specifying variant terms"
        when (val stock = parseOptionalAny(row.stockQuantity)) {
            SupplierFormsNum.Empty, is SupplierFormsNum.Garbage ->
                issues["variants.$formIndex.stockQuantity"] = "Variant stock must be a valid number"
            is SupplierFormsNum.Inexact -> issues["variants.$formIndex.stockQuantity"] = stock.message("Variant stock")
            // parseOptionalAny never answers NonPositive — listed for sealed exhaustiveness.
            SupplierFormsNum.NonPositive ->
                issues["variants.$formIndex.stockQuantity"] = "Variant stock cannot be negative"
            is SupplierFormsNum.Value -> if (stock.n < 0.0) {
                issues["variants.$formIndex.stockQuantity"] = "Variant stock cannot be negative"
            }
        }
        when (val override = parseOptionalPositive(row.priceOverride, scale = 2)) {
            is SupplierFormsNum.NonPositive ->
                issues["variants.$formIndex.priceOverride"] = "Price override must be greater than 0"
            is SupplierFormsNum.Garbage ->
                issues["variants.$formIndex.priceOverride"] = "Price override must be a valid number"
            is SupplierFormsNum.Inexact -> issues["variants.$formIndex.priceOverride"] = override.message("Price override")
            is SupplierFormsNum.Value, SupplierFormsNum.Empty -> Unit
        }
        if (row.sku.trim().length > 100) {
            issues["variants.$formIndex.sku"] = "Variant SKU must be 100 characters or fewer"
        }
    }

    if (hasVariants && issues.keys.none { it.startsWith("variants.") } && supplierListingVariantStockTotal(s.variantRows) == null) {
        issues["stockQuantity"] = "Total variant stock is too large to store exactly"
    }

    // Price tiers: any explicitly entered term activates its row. A row
    // containing only a max cannot silently discard that declared quantity.
    // field issues key by the FORM row index, the payload order drives the
    // superRefine numbering below (the web's exact split).
    val parsedTiers = mutableListOf<SupplierFormsParsedTier>()
    s.tierRows.forEachIndexed { formIndex, row ->
        if (row.minQty.isBlank() && row.maxQty.isBlank() && row.pricePerUnit.isBlank()) return@forEachIndexed
        val min = parseRequiredPositive(row.minQty)
        when (min) {
            SupplierFormsNum.Empty, is SupplierFormsNum.NonPositive ->
                issues["priceTiers.$formIndex.minQty"] = "Tier ${formIndex + 1}: minimum quantity must be greater than 0"
            is SupplierFormsNum.Garbage ->
                issues["priceTiers.$formIndex.minQty"] = "Tier ${formIndex + 1}: minimum quantity must be a valid number"
            is SupplierFormsNum.Inexact -> issues["priceTiers.$formIndex.minQty"] = min.message("Tier ${formIndex + 1}: minimum quantity")
            is SupplierFormsNum.Value -> Unit
        }
        val max = parseOptionalPositive(row.maxQty, scale = 2)
        when (max) {
            is SupplierFormsNum.NonPositive ->
                issues["priceTiers.$formIndex.maxQty"] = "Tier ${formIndex + 1}: maximum quantity must be greater than 0"
            is SupplierFormsNum.Garbage ->
                issues["priceTiers.$formIndex.maxQty"] = "Tier ${formIndex + 1}: maximum quantity must be a valid number"
            is SupplierFormsNum.Inexact -> issues["priceTiers.$formIndex.maxQty"] = max.message("Tier ${formIndex + 1}: maximum quantity")
            is SupplierFormsNum.Value, SupplierFormsNum.Empty -> Unit
        }
        val price = parseRequiredPositive(row.pricePerUnit)
        when (price) {
            SupplierFormsNum.Empty, is SupplierFormsNum.NonPositive ->
                issues["priceTiers.$formIndex.pricePerUnit"] = "Tier ${formIndex + 1}: tier price must be greater than 0"
            is SupplierFormsNum.Garbage ->
                issues["priceTiers.$formIndex.pricePerUnit"] = "Tier ${formIndex + 1}: tier price must be a valid number"
            is SupplierFormsNum.Inexact -> issues["priceTiers.$formIndex.pricePerUnit"] = price.message("Tier ${formIndex + 1}: tier price")
            is SupplierFormsNum.Value -> Unit
        }
        if (min is SupplierFormsNum.Value && price is SupplierFormsNum.Value) {
            parsedTiers += SupplierFormsParsedTier(
                min = min.n,
                max = (max as? SupplierFormsNum.Value)?.n,
                price = price.n,
            )
        }
    }

    if (issues.isNotEmpty()) return issues

    // superRefine — every tier is a wholesale discount, ranges never
    // overlap, min quantities strictly increase, one open-ended LAST tier.
    val basePrice = parseRequiredPositive(form.basePrice)
    val base = (basePrice as? SupplierFormsNum.Value)?.n ?: return issues
    val refineMessages = mutableListOf<String>()

    parsedTiers.forEachIndexed { index, tier ->
        if (tier.price > base) {
            refineMessages += "Tier ${index + 1}: tier price must be ≤ the base price (wholesale discount)"
        }
        val maxQty = tier.max
        if (maxQty != null && maxQty < tier.min) {
            refineMessages += "Tier ${index + 1}: max quantity must be ≥ min quantity"
        }
    }

    val sorted = parsedTiers.sortedBy { it.min }
    for (i in 1 until sorted.size) {
        val prev = sorted[i - 1]
        val cur = sorted[i]
        if (cur.min <= prev.min) {
            refineMessages += "Tier starting at ${fmtQty(cur.min)}: min quantities must strictly increase"
        }
        val prevMax = prev.max
        if (prevMax != null && cur.min <= prevMax) {
            refineMessages +=
                "Tier starting at ${fmtQty(cur.min)}: quantity ranges overlap with the tier ending at ${fmtQty(prevMax)}"
        }
        if (prevMax == null) {
            refineMessages += "Only the LAST tier may be open-ended (empty max quantity)"
        }
    }

    if (refineMessages.isNotEmpty()) {
        issues["priceTiers"] = refineMessages.joinToString("\n")
    }
    return issues
}

/* ─── Payload build (all parsing checked again before creating the wire payload) ─── */

internal fun buildSupplierListingPayload(s: SupplierAddProductFormUiState): SupplierFormsCreatePayload {
    require(validateSupplierListingForm(s).isEmpty()) { "Correct the listing terms before submission" }
    val form = s.form
    val bundleSize = (parseOptionalPositive(form.bundleSize, scale = 2) as? SupplierFormsNum.Value)?.n
    val weightKg = (parseOptionalPositive(form.weightKg, scale = 3) as? SupplierFormsNum.Value)?.n
    val moq = (parseRequiredPositive(form.moq) as SupplierFormsNum.Value).n
    val maxOrderQty = (parseOptionalPositive(form.maxOrderQty, scale = 2) as? SupplierFormsNum.Value)?.n
    val basePrice = (parseRequiredPositive(form.basePrice) as SupplierFormsNum.Value).n
    val stockQuantity = if (supplierListingHasVariants(s.variantRows))
        requireNotNull(supplierListingVariantStockTotal(s.variantRows))
    else (parseOptionalAny(form.stockQuantity) as SupplierFormsNum.Value).n
    val stockAlertThreshold = (parseOptionalAny(form.stockAlertThreshold) as? SupplierFormsNum.Value)?.n
    val readyRows = s.imageRows.filter { it.status == SupplierFormsImageStatus.READY }

    return SupplierFormsCreatePayload(
        name = form.name.trim(),
        categoryId = form.categoryId,
        description = form.description.trim(),
        brand = form.brand.trim().takeIf(String::isNotEmpty),
        sku = form.sku.trim().takeIf(String::isNotEmpty),
        unit = form.unit,
        bundleSize = bundleSize,
        weightKg = weightKg,
        moq = moq,
        maxOrderQty = maxOrderQty,
        basePrice = basePrice,
        currency = "BDT",
        stockQuantity = stockQuantity,
        stockAlertThreshold = stockAlertThreshold,
        isCustomizable = form.isCustomizable,
        thumbnailUrl = readyRows.firstOrNull()?.remoteUrl,
        images = readyRows.mapIndexed { index, row ->
            SupplierFormsImagePayload(imageUrl = row.remoteUrl, sortOrder = index)
        },
        variants = s.variantRows
            .filter { it.variantName.trim().isNotEmpty() && it.variantValue.trim().isNotEmpty() }
            .map { row ->
                SupplierFormsVariantPayload(
                    variantName = row.variantName.trim(),
                    variantValue = row.variantValue.trim(),
                    sku = row.sku.trim().takeIf(String::isNotEmpty),
                    stockQuantity = (parseOptionalAny(row.stockQuantity) as SupplierFormsNum.Value).n,
                    priceOverride = (parseOptionalPositive(row.priceOverride, scale = 2) as? SupplierFormsNum.Value)?.n,
                )
            },
        priceTiers = s.tierRows
            .filter { it.minQty.isNotBlank() || it.maxQty.isNotBlank() || it.pricePerUnit.isNotBlank() }
            .map { row ->
                SupplierFormsTierPayload(
                    minQty = (parseRequiredPositive(row.minQty) as SupplierFormsNum.Value).n,
                    maxQty = (parseOptionalPositive(row.maxQty, scale = 2) as? SupplierFormsNum.Value)?.n,
                    pricePerUnit = (parseRequiredPositive(row.pricePerUnit) as SupplierFormsNum.Value).n,
                )
            },
    )
}

private fun SupplierFormsVariantRow.hasDeclaredTerms(): Boolean =
    listOf(variantName, variantValue, sku, stockQuantity, priceOverride).any(String::isNotBlank)

internal fun supplierListingHasVariants(rows: List<SupplierFormsVariantRow>): Boolean = rows.any { it.hasDeclaredTerms() }

/** Product availability is the exact sum of real child stock. The server
 * derives this value too. No stale independent stock is implied or serialized. */
internal fun supplierListingVariantStockTotal(rows: List<SupplierFormsVariantRow>): Double? {
    val declared = rows.filter { it.hasDeclaredTerms() }
    if (declared.isEmpty()) return null
    var total = BigDecimal.ZERO
    for (row in declared) {
        if (row.variantName.isBlank() || row.variantValue.isBlank()) return null
        val stock = (parseOptionalAny(row.stockQuantity) as? SupplierFormsNum.Value)?.n ?: return null
        if (stock < 0.0) return null
        total = total.add(BigDecimal.valueOf(stock))
    }
    return (parseExactListingNumber(total.toPlainString(), scale = 2) as? SupplierFormsNum.Value)?.n
}

/** A number can leave the form only when the user's declared decimal amount
 * is representable exactly at the current server purchase/BDT/weight grid. */
private sealed interface SupplierFormsNum {
    data object Empty : SupplierFormsNum
    data class Value(val n: Double) : SupplierFormsNum
    data object NonPositive : SupplierFormsNum
    data object Garbage : SupplierFormsNum
    data class Inexact(val scale: Int, val tooLarge: Boolean = false) : SupplierFormsNum {
        fun message(field: String): String = if (tooLarge) "$field is too large to store exactly"
            else "$field must use at most $scale decimal places"
    }
}

private val MAX_EXACT_GRID_INTEGER = BigDecimal("9007199254740991")

private fun parseExactListingNumber(raw: String, scale: Int): SupplierFormsNum {
    val text = normalizedQuantityInput(raw)
    if (text.isEmpty()) return SupplierFormsNum.Empty
    if (text.length > 100) return SupplierFormsNum.Garbage
    val decimal = text.toBigDecimalOrNull() ?: return SupplierFormsNum.Garbage
    val meaningfulScale = runCatching { decimal.stripTrailingZeros().scale() }
        .getOrElse { return SupplierFormsNum.Inexact(scale, tooLarge = true) }
    if (meaningfulScale > scale) return SupplierFormsNum.Inexact(scale)
    if (decimal.abs() > MAX_EXACT_GRID_INTEGER.movePointLeft(scale)) return SupplierFormsNum.Inexact(scale, tooLarge = true)
    val value = decimal.toDouble()
    if (!value.isFinite() || BigDecimal.valueOf(value).compareTo(decimal) != 0)
        return SupplierFormsNum.Inexact(scale, tooLarge = true)
    return SupplierFormsNum.Value(value)
}

private fun parseOptionalPositive(raw: String, scale: Int): SupplierFormsNum =
    when (val number = parseExactListingNumber(raw, scale)) {
        is SupplierFormsNum.Value -> if (number.n > 0.0) number else SupplierFormsNum.NonPositive
        else -> number
    }

private fun parseOptionalAny(raw: String): SupplierFormsNum = parseExactListingNumber(raw, scale = 2)
private fun parseRequiredPositive(raw: String): SupplierFormsNum = parseOptionalPositive(raw, scale = 2)

/** JS number interpolation (10.0 prints as "10" in the contract's messages). */
private fun fmtQty(n: Double): String =
    if (n == Math.floor(n) && !n.isInfinite()) n.toLong().toString() else n.toString()

/** One contract-valid tier (post-parse) used by the superRefine mirror. */
private data class SupplierFormsParsedTier(val min: Double, val max: Double?, val price: Double)
