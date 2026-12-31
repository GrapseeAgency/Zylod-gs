package com.zylod.wholesale.ui.logistics
import org.junit.Assert.*
import org.junit.Test

class PublicWarehouseContractTest{
    private fun row(id:String)=PublicFacility(id,"গুদাম "+id,"s","প্রকাশক","ঢাকা","শহর","ঠিকানা",null,"approved")
    private fun page(ids:List<String>,more:Boolean)=PublicFacilityPage(true,ids.map(::row),ids.size,3,listOf("ঢাকা","খুলনা"),7,FacilityCursor(2,more,if(more)ids.last()else null),false,false)
    @Test fun cursorAndPublishedDistrictFacts(){val one=FacilityShelf().add(page(listOf("a","b"),true),"ঢাকা",null,2)!!;assertEquals(7,one.all);assertNull(one.add(page(listOf("c"),false),"ঢাকা","other",2));val all=one.add(page(listOf("c"),false),"ঢাকা","b",2)!!;assertEquals(listOf(null,null,"b"),all.rows.map{it.from});assertNull(all.next)}
    @Test fun noGuessedEntitlementsOrMixedRows(){val p=page(listOf("a","b"),true);assertNull(FacilityShelf().add(p.copy(locationReservationsEnabled=true),null,null,2));assertFalse(p.valid("খুলনা",null,2));assertFalse(p.copy(data=p.data.map{it.copy(verificationStatus="pending")}).valid(null,null,2));assertFalse(p.copy(pagination=FacilityCursor(2,true,"invented")).valid(null,null,2))}
    @Test fun identityAndAddressAreNotManufactured(){val x=row("a").copy(city="ঢাকা",addressLine2=" ");assertEquals("ঠিকানা, ঢাকা",x.address());assertFalse(x.copy(id="").valid());val s=FacilityShelf().add(page(listOf("a","b"),true),null,null,2)!!;assertNull(s.add(page(listOf("a"),false),null,"b",2))}
}
