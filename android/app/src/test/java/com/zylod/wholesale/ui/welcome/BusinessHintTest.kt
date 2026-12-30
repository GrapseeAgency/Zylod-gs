package com.zylod.wholesale.ui.welcome

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BusinessHintTest {
    @Test fun restoresOnlyExplicitKnownLocalHints() {
        assertEquals(BusinessHint.Retail, BusinessHint.fromSaved("retail"))
        assertEquals(BusinessHint.Wholesale, BusinessHint.fromSaved("wholesale"))
        assertNull(BusinessHint.fromSaved(null))
        assertNull(BusinessHint.fromSaved(""))
        assertNull(BusinessHint.fromSaved("supplier"))
        assertNull(BusinessHint.fromSaved("admin"))
    }
}
