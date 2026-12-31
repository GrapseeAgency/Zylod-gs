package com.zylod.wholesale.ui.finance

import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class RemoveReviewedReferenceTest {
    @Test fun lostReplyIsReconciledByOneReadNotAnotherDelete() = runBlocking {
        var row: String? = "original"
        var writes = 0
        var reads = 0
        val result = removeReviewedReference("original", { true }, { reads++; row }) {
            writes++; row = null; error("connection lost")
        }
        assertEquals(RemovalResult.NoLongerListed, result)
        assertEquals(1, writes)
        assertEquals(2, reads)
    }
    @Test fun changedOrMissingReviewMakesNoWrite() = runBlocking {
        for (newValue in listOf("changed", null)) {
            assertEquals(RemovalResult.Changed, removeReviewedReference("old", { true }, { newValue }) { fail() })
        }
    }
    @Test fun staleSessionNeverDeliversNewAccountResult() = runBlocking {
        var current = true
        assertEquals(RemovalResult.SessionChanged, removeReviewedReference("same", { current },
            { current=false; "same" }) { fail() })
    }
    @Test fun deniedOrInconclusiveWriteIsNotSuccess() = runBlocking {
        var writes = 0
        assertEquals(RemovalResult.Unconfirmed, removeReviewedReference("old",{true},{ "old" }) { writes++ })
        assertEquals(1,writes)
        var reads=0
        assertEquals(RemovalResult.Unconfirmed, removeReviewedReference("old",{true},{
            if(++reads==1) "old" else error("offline")
        }) { })
    }
}
