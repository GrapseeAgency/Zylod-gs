package com.zylod.wholesale.ui.home

import com.zylod.wholesale.data.api.AddressDto

/** Only a display label and the address book's actual districts leave this projection.
 * No contact, street, credential, or private address list enters the public Home cache. */
sealed interface HomeDeliveryDistricts {
    data object Guest: HomeDeliveryDistricts
    data object Loading: HomeDeliveryDistricts
    data object Failed: HomeDeliveryDistricts
    data class Known(val defaultLabel:String?,val defaultDistrict:String?,val districts:List<String>):HomeDeliveryDistricts
}
internal fun homeDistricts(rows:List<AddressDto>?):HomeDeliveryDistricts{
    if(rows==null)return HomeDeliveryDistricts.Failed
    val chosen=rows.singleOrNull{it.isDefault}
    fun String?.field()=this?.trim()?.takeIf{it.isNotBlank()&&!it.any(Char::isISOControl)}
    val label=chosen?.let{ row->
        listOfNotNull(row.city.field()?:row.district.field(),row.country.field()).distinct().joinToString(", ").takeIf{it.isNotBlank()}
    }
    return HomeDeliveryDistricts.Known(label,chosen?.district.field(),rows.mapNotNull{it.district.field()}.distinct())
}
