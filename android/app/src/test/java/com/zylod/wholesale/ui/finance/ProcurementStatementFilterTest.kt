package com.zylod.wholesale.ui.finance
import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test
class ProcurementStatementFilterTest{
 @Test fun calendarWindowAndNumberMustRemainExactlySelected(){
    assertEquals("2028-02-29",statementDay("২০২৮-০২-২৯"));assertNull(statementDay("২০২৬-০২-২৯"))
    assertTrue(StatementFilters("partial","custom","2025-05-01","2025-05-01","QA-003").valid())
    assertFalse(StatementFilters(period="custom",from="2026-12-05",to="2026-12-04").valid())
    assertNull(statementQuery("from=2025-01-01"));assertNull(statementQuery("view=operator"))
    assertNull(statementQuery("orderNumber=A&orderNumber=B"));assertEquals("ORDER-AB 4",statementQuery("orderNumber=ORDER-AB%204")?.orderNumber)
 }
 @Test fun saleAndPurchaseDocumentsNeverSubstituteAcrossTheSameOrderId(){
    val p=CommercialDocument("order","INV","O-22","order_statement","BDT",grandTotal=37.25)
    val s=p.copy(documentType="supplier_order_statement",grandTotal=12.25)
    assertTrue(p.matches("order",false));assertFalse(s.matches("order",false));assertTrue(s.matches("O-22",true));assertFalse(p.matches("O-22",true))
    val sale=CommercialArchive(true,listOf(CommercialSummary("order","INV","O-22","supplier_order_statement")),CommercialPosition(totalMatching=1))
    assertNull(archivePage(emptyList(),sale,false));assertNotNull(archivePage(emptyList(),sale,true))
 }
}
