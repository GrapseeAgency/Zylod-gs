package com.zylod.wholesale.ui.finance

import com.zylod.wholesale.data.api.*
import org.junit.Assert.*
import org.junit.Test

class CommercialStatementTest {
    private val row=CommercialSummary("rec","INV-1","ORD-1","supplier_order_statement",grandTotal=12.25,paymentStatus="paid")
    @Test fun validatesScopedPaginationAndEmptyEnd(){
        val next=CommercialPosition(true,"rec","2026-01-01T00:00:00.000Z")
        assertEquals(next,archivePage(emptyList(),CommercialArchive(true,listOf(row),next),true)?.second)
        assertNull(archivePage(emptyList(),CommercialArchive(true,listOf(row.copy(documentType="order_statement")),next),true))
        assertNull(archivePage(emptyList(),CommercialArchive(true,listOf(row),next.copy(nextBefore=null)),true))
        assertEquals(1,archivePage(listOf(row),CommercialArchive(true,listOf(row),CommercialPosition()),true)?.first?.size)
    }
    @Test fun recordedDetailsKeepOptionPackAndPaymentEvidence(){
        val line=CommercialLine("l","Today","Today",1.0,12.25,12.25,CommercialIdentity("Original","Shade: Indigo","OPT-12","BASE"),CommercialBasis("bundle","pcs",12.0))
        val doc=CommercialDocument("rec","INV-1","ORD-1","order_statement","BDT",items=listOf(line),grandTotal=42.25,paymentStatus="partial",verifiedReceived=10.0,verifiedRefunded=0.0,balanceDue=32.25,freightEvidence=CommercialFreight(5.0,1,1))
        assertTrue(doc.matches("rec",false));assertFalse(doc.matches("other",false));assertFalse(doc.matches("rec",true))
        val bn=StatementLabels(true).facts(doc).toMap()
        assertEquals("৳৩২.২৫",bn["নথিভুক্ত মূল্যের অবশিষ্ট"]);assertTrue(bn["পরিমাণ × একক মূল্য"]!!.contains("বান্ডিল (১২ পিস)"))
        assertEquals("OPT-12",bn["বিকল্পের SKU"]);assertEquals("১ চালান",bn["আলাদা পরিবহন, মোটে নেই"])
        assertTrue(StatementLabels(false).facts(doc.copy(paymentStatus="paid",verifiedReceived=0.0)).none{it.first=="Balance against recorded charge"})
    }
    @Test fun receiptPaymentStatusUsesActualRecordsAndDhakaOrderDate(){
        val bn=StatementLabels(true)
        assertEquals("অপেক্ষমাণ",bn.status("pending"));assertEquals("অপরিশোধিত",bn.status("unpaid"))
        assertEquals("ব্যাংক ট্রান্সফার, ওয়ালেট",bn.paymentMethod("bank_transfer, wallet"))
        assertTrue(bn.orderDate("2026-12-30T18:03:00.000Z")!!.contains("৩১"))
        assertNull(bn.orderDate("2026-02-31T17:00:00.000Z"))
        val full=CommercialDocument(id="a",orderNumber="QA",documentType="order_statement",currency="BDT",paymentStatus="partial",verifiedReceived=10.0,verifiedRefunded=0.0,balanceDue=32.25)
        assertEquals("৳৩২.২৫",bn.paymentFacts(full).toMap()["নথিভুক্ত মূল্যের অবশিষ্ট"])
        val own=full.copy(documentType="supplier_order_statement",releasedSupplierProceeds=0.0)
        assertTrue(bn.paymentFacts(own).none{it.first=="সফল প্রাপ্তি" || it.first=="নথিভুক্ত মূল্যের অবশিষ্ট"})
    }
    @Test fun compactDocumentMakesUnverifiedHistoricalLabelsVisible(){
        val l=StatementLabels(false)
        val old=CommercialLine(name="Renamed catalog display",quantity=1.25,total=25.0)
        assertEquals("Renamed catalog display · Order-time identity unverified",l.compactLineName(old))
        assertEquals("Original order line",l.compactLineName(old.copy(originalItem=CommercialIdentity(productName="Original order line"))))
        val bn=StatementLabels(true)
        assertTrue(bn.compactLineName(old).contains("মূল পরিচয় যাচাই হয়নি"))
    }
    @Test fun issuedOriginalDoesNotBecomeLocalStatementCopy(){
        val l=StatementLabels(false);val d=CommercialDocument(invoiceNumber="INV/QA",issuedPdfStatus="no_issued_file_on_record")
        assertEquals("No issued file on record",l.issuedFile(d))
        assertEquals("Issued file not verified",l.issuedFile(d.copy(issuedPdfStatus=null)))
        assertEquals("INV_QA-statement-copy.pdf",l.copyFilename(d))
    }
    @Test fun selectedPdfExportsFrozenBytes(){
        val doc=CommercialDocument(id="order",currency="BDT",documentType="order_statement")
        val bytes=byteArrayOf(1,2,3,4)
        val pdf=StatementPdfPayload(doc,true,2,bytes)
        bytes[0]=9
        val exported=java.io.ByteArrayOutputStream()
        pdf.writeTo(exported)
        assertArrayEquals(byteArrayOf(1,2,3,4),exported.toByteArray())
        assertEquals(2,pdf.pages);assertSame(doc,pdf.document)
    }
    @Test fun scopedDocumentNeverTurnsParentPaidIntoReleasedProceeds(){
        val doc=CommercialDocument("rec","INV-1","ORD-1","supplier_order_statement","BDT",grandTotal=12.25,paymentStatus="paid",releasedSupplierProceeds=0.0)
        val facts=StatementLabels(false).facts(doc).toMap()
        assertEquals("Paid",facts["Whole-order payment"]);assertEquals("৳0.00",facts["Your escrow released"]);assertFalse(facts.containsKey("Successful receipts"))
        val unknown=CommercialLine(name="Display label",unitPrice=20.0,quantity=1.25,total=25.0)
        assertTrue(StatementLabels(false).facts(doc.copy(items=listOf(unknown))).any{it.first=="Original unit or pack" && it.second=="Not verified"})
    }
}
