package com.zylod.wholesale.ui.finance
import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class WalletLedgerReadTest{
    private val en=StatementLabels(false)
    private val bn=StatementLabels(true)
    @Test fun signedAmountsRetainLedgerCurrencyAndNeutralZero(){
        assertEquals("−৳8.25",en.ledgerMoney(-8.25,"BDT",true));assertEquals("+USD 7.25",en.ledgerMoney(7.25,"USD",true))
        assertEquals("৳০.০০",bn.ledgerMoney(-0.0,"BDT",true));assertEquals("−৳৮.২৫",bn.ledgerMoney(-8.25,"BDT",true))
        assertEquals("Not recorded",en.ledgerMoney(null,"BDT"));assertEquals("Not recorded",en.ledgerMoney(9.0,null));assertEquals("Not recorded",en.ledgerMoney(1.005,"BDT"))
    }
    @Test fun dateFilterIsStrictAndAcceptsBengaliNumerals(){
        assertEquals("২০২৪-০২-২৯",ledgerDisplayDate("2024-02-29",true));assertEquals("2024-02-29",ledgerDisplayDate("2024-02-29",false));assertEquals("2024-02-29",ledgerLatinDigits(ledgerDisplayDate("2024-02-29",true)));assertTrue(ledgerValidDate(ledgerLatinDigits("২০২৪-০২-২৯")));assertFalse(ledgerValidDate("2026-02-29"));assertFalse(ledgerValidDate("2026-02-31"));assertFalse(ledgerValidDate("2026-2-2"))
        assertEquals("2026-06-11",ledgerDateRange(java.util.Date.from(java.time.Instant.parse("2026-06-10T18:00:00Z")).time).second)
    }
    @Test fun refusesUnsupportedLedgerAndPartialCursor(){
        val row=WalletTransactionDto(id="id",status="recorded",currency="BDT",currencySource="posting")
        val ok=WalletTransactionsDataDto(listOf(row),1,hasMore=true,nextCursor="id",nextBefore="2026-06-10T18:00:00.000Z")
        assertNull(ledgerPageResult(emptyList(),ok.copy(transactions=listOf(row.copy(currencySource="conflicting"))))!!.first.single().currency);assertNull(originalPostingCurrency("USD",null));assertEquals("BDT",originalPostingCurrency("BDT","order_debit"));
        assertNotNull(ledgerPageResult(emptyList(),ok));assertNull(ledgerPageResult(emptyList(),ok.copy(nextBefore=null)))
        assertNotNull(ledgerPageResult(emptyList(),ok.copy(transactions=listOf(row.copy(currency=null)))));assertNull(ledgerPageResult(emptyList(),ok.copy(transactions=listOf(row.copy(currency="৳")))));assertNull(ledgerPageResult(emptyList(),ok.copy(transactions=listOf(row.copy(status="completed")))))
    }

    @Test fun walletIssueDraftIsBoundToOriginCredentialAndTime(){
        assertNull(WalletIssueHandoff.prepare("reference","short","session","origin",0))
        val k=WalletIssueHandoff.prepare("reference","A sufficiently long fictitious narrative.","session","origin",100)!!
        assertEquals("reference",WalletIssueHandoff.resolve(k,"session","origin",101)?.id)
        assertNull(WalletIssueHandoff.resolve(k,"other","origin",102));assertNull(WalletIssueHandoff.resolve(k,"session","other",102))
        assertNull(WalletIssueHandoff.resolve(k,"session","origin",301000));WalletIssueHandoff.clear(k)
        assertNull(WalletIssueHandoff.resolve(k,"session","origin",102))
    }
}
