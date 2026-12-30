package com.zylod.wholesale.ui.samples

import com.zylod.wholesale.data.api.BuyerSampleRecord
import com.zylod.wholesale.ui.orderdetail.recordedBasis
import com.zylod.wholesale.ui.orderdetail.recordedMoney
import com.zylod.wholesale.ui.orderdetail.recordedNumber

internal fun BuyerSampleRecord.allowedAction()=when(status){"requested"->"cancel";"shipped"->"deliver";else->null}
internal fun BuyerSampleRecord.titleLabel():String =
    requestedItem?.takeIf {itemEvidence=="request_snapshot"}?.productName?.takeIf(String::isNotBlank)
        ?: product?.name?.takeIf(String::isNotBlank)?.let {"Current listing: "+it} ?: "Sample request"
internal fun BuyerSampleRecord.sampleFacts():List<String> = buildList {
    val item=requestedItem?.takeIf {itemEvidence=="request_snapshot"}
    val basis=item?.let { recordedBasis(it.unit,it.baseUnit,it.bundleSize) }
    add("Requested: "+when {quantity==null -> "quantity not recorded"; basis!=null -> basis.quantity(quantity);else -> recordedNumber(quantity)+" · purchase unit not recorded"})
    if(basis?.bundleSize!=null) add(basis.description)
    when {
        item?.selection=="variant" && !item.variantId.isNullOrBlank() -> {
            add("Requested option: "+listOfNotNull(item.variantName,item.variantValue).filter(String::isNotBlank).joinToString(": ").ifBlank {"Label not recorded"})
            item.variantSku?.takeIf(String::isNotBlank)?.let { add("Option SKU: "+it) }
        }
        item?.selection=="listing_with_options" -> add("Listing-level request · no option selected")
        item?.selection=="listing" -> add("Listing requested without a variant")
        else -> add("Original option not recorded")
    }
    item?.productSku?.takeIf(String::isNotBlank)?.let {add("Listing SKU: "+it)}
    add(when {
        valueDeclarationEvidence=="explicit" && declaredValueStatus=="declared" && samplePrice!=null && samplePrice.isFinite() && samplePrice>=0 ->
            "Supplier-declared sample value: "+recordedMoney(samplePrice)+" (not a payment)"
        valueDeclarationEvidence=="legacy_unknown" -> "Historical value · explicit declaration not verified"
        else -> "No explicit supplier value recorded"
    })
    product?.supplierName?.takeIf(String::isNotBlank)?.let {add("Supplier: "+it)}
    val address=shippingAddress
    val where=address?.let {listOfNotNull(it.addressLine1,it.addressLine2,it.city,it.district,it.postalCode,it.country).filter(String::isNotBlank).distinct().joinToString(", ")}.orEmpty()
    if(addressEvidence=="request_snapshot") {
        address?.companyName?.takeIf(String::isNotBlank)?.let {add("Company at request: "+it)}
        address?.contactName?.takeIf(String::isNotBlank)?.let {add("Recipient at request: "+it)}
        address?.contactPhone?.takeIf(String::isNotBlank)?.let {add("Contact at request: "+it)}
    }
    add(when {
        addressEvidence=="request_snapshot" && where.isNotBlank() -> "Address at request: "+where
        addressEvidence=="live_unverified" && where.isNotBlank() -> "Current address-book entry (not verified as original): "+where
        else -> "Shipping address not recorded"
    })
}
