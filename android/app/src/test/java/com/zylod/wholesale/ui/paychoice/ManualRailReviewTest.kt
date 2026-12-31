package com.zylod.wholesale.ui.paychoice

import org.junit.Assert.*
import org.junit.Test

class ManualRailReviewTest {
    @Test fun exactReadOnlyHandoffsRoundTripBothLocalRails() {
        for (rail in ManualRail.entries) assertEquals(rail, ManualRail.fromReviewQuery(rail.reviewQuery))
    }
    @Test fun noUnrecognizedOrCompositeSelectionIsEverApplied() {
        for (q in listOf("","reviewManual=upi","reviewManual=bkash&id=1","reviewManual=bkash&reviewManual=nagad","reviewManual=BKASH","reviewManual=nagad#x"))
            assertNull(ManualRail.fromReviewQuery(q))
    }
    @Test fun availabilityReflectsIndividualCurrentReceivingConfiguration() {
        assertTrue(ManualRail.Bkash.configured(true,false))
        assertFalse(ManualRail.Nagad.configured(true,false))
        assertFalse(ManualRail.Bkash.configured(null,true))
        assertTrue(ManualRail.Nagad.configured(null,true))
        for (rail in ManualRail.entries) assertFalse(rail.configured(null,null))
    }
}
