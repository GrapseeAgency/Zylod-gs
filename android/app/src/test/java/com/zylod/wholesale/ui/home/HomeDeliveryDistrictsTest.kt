package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.AddressDto
import org.junit.Assert.*
import org.junit.Test

class HomeDeliveryDistrictsTest {
    @Test fun cityDisplayDoesNotInventAQuoteDistrictOrCopyContacts(){
        val a=AddressDto(id="one",city="Uttara",district="Dhaka",country="Bangladesh",contactName="Private buyer",contactPhone="private-phone",addressLine1="private-street",isDefault=true)
        val b=AddressDto(id="two",city="Town",district="Gazipur")
        val data=homeDistricts(listOf(a,b,b)) as HomeDeliveryDistricts.Known
        assertEquals("Uttara, Bangladesh",data.defaultLabel);assertEquals("Dhaka",data.defaultDistrict)
        assertEquals(listOf("Dhaka","Gazipur"),data.districts)
        assertFalse(data.toString().contains("private",ignoreCase=true))
        val onlyCity=homeDistricts(listOf(a.copy(district=null))) as HomeDeliveryDistricts.Known
        assertNull(onlyCity.defaultDistrict);assertTrue(onlyCity.districts.isEmpty())
    }
    @Test fun missingAmbiguousAndUnavailableNeverBecomeTheFirstDistrict(){
        assertEquals(HomeDeliveryDistricts.Failed,homeDistricts(null))
        assertEquals(HomeDeliveryDistricts.Known(null,null,emptyList()),homeDistricts(emptyList()))
        val ambiguous=homeDistricts(listOf(AddressDto(district="A",isDefault=true),AddressDto(district="B",isDefault=true))) as HomeDeliveryDistricts.Known
        assertNull(ambiguous.defaultLabel);assertNull(ambiguous.defaultDistrict);assertEquals(listOf("A","B"),ambiguous.districts)
    }
}
