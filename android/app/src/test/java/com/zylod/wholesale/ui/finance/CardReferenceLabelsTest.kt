package com.zylod.wholesale.ui.finance

import org.junit.Assert.*
import org.junit.Test

class CardReferenceLabelsTest {
    @Test fun knownSuffixUsesBanglaDigitsAndPreservesLeadingZeroes() {
        assertEquals("•••• ০০১২", maskedCardLabel("0012", true))
        assertEquals("•••• 0012", maskedCardLabel("0012", false))
    }
    @Test fun missingOrUnexpectedShapeNeverBecomesAnInstrument() {
        for (raw in listOf(null, "", "12", "00012", "১২৩৪", "A123", " 1234")) {
            assertNull(cardSuffix(raw))
            assertEquals("শেষ চার অঙ্ক নথিভুক্ত নেই", maskedCardLabel(raw, true))
        }
    }
}
