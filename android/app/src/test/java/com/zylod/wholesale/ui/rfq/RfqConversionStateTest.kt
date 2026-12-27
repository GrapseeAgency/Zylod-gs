package com.zylod.wholesale.ui.rfq

import com.zylod.wholesale.data.api.AddressDto
import com.zylod.wholesale.data.api.RfqOfferDto
import org.junit.Assert.*
import org.junit.Test

class RfqConversionStateTest {
    private val terms=RfqConversionTerms("rfq","buyer","quote",3,"Supplier","Measured order",30.0,
        listOf(RfqOfferDto(productId="p",productName="Rice",supplierId="s",unit="kg",baseUnit="kg",bundleSize=null,
            quantity=.25,pricePerUnit=120.0,totalPrice=30.0)),false,false)
    @Test fun ownAddressAndExplicitSeparateShippingAreBothRequired() {
        val a=AddressDto(id="owned-address",userId="buyer",isDefault=true)
        val ready=RfqConversionState("rfq",loading=false,terms=terms,addresses=listOf(a))
        assertFalse(ready.canSubmit)
        assertFalse(ready.copy(shippingAgreedSeparately=true).canSubmit)
        assertFalse(ready.copy(selectedAddressId="foreign-address",shippingAgreedSeparately=true).canSubmit)
        assertFalse(ready.copy(selectedAddressId="owned-address").canSubmit)
        val reviewed=ready.copy(selectedAddressId="owned-address",shippingAgreedSeparately=true)
        assertTrue(reviewed.canSubmit)
        assertFalse(reviewed.copy(addresses=listOf(a.copy(userId="foreign-buyer"))).canSubmit)
        assertFalse(reviewed.copy(addresses=listOf(a.copy(userId=null))).canSubmit)
        assertFalse(reviewed.copy(submitting=true).canSubmit)
        assertFalse(reviewed.copy(statusUnknown=true).canSubmit)
        assertFalse(reviewed.copy(loading=true).canSubmit)
        assertFalse(reviewed.copy(terms=null).canSubmit)
    }
}
