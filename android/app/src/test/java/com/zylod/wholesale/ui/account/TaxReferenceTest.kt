package com.zylod.wholesale.ui.account
import org.junit.Test
import org.junit.Assert.*
import kotlinx.serialization.json.Json
import javax.crypto.spec.SecretKeySpec
class TaxReferenceTest{
 private val effects=TaxScope(true,false,false,false,false,false);private val old=TaxBasis(2,"••••A431","approved","3".repeat(64))
 @Test fun exactDigitsOnly(){assertEquals("012345678901",normalizeTin("০১২৩৪৫৬৭৮৯০১"));listOf("12345","12.3456789012","0000 12345678","١٢٣٤٥٦٧٨٩٠١٢","\u200B123456789012").forEach{assertNull(normalizeTin(it))};assertFalse(safeTaxMask("123456789012"));assertTrue(safeTaxMask("••••"));assertFalse(safeTaxMask("••••name@example.invalid"))}
 @Test fun pendingNeverStoresNumberAndDoesNotTrustSameSuffix(){val secret=SecretKeySpec(ByteArray(32){(it+2).toByte()},"HmacSHA256");val key="receipt-0123456789";val raw="১২৩৪৫৬৭৮৪৩২১";val mark=taxIntentMarker(secret,key,raw)!!;val p=TaxPending(key,"s","p",old,"••••4321",mark)
 assertTrue(p.valid());val stored=Json.encodeToString(TaxPending.serializer(),p);assertFalse(stored.contains("123456784321"));assertFalse(stored.contains(raw));assertFalse(stored.contains("\"taxId\""));assertEquals("123456784321",p.exact(raw,mark)?.taxId);assertNull(p.exact("888888884321",taxIntentMarker(secret,key,"888888884321")));assertNull(p.exact(raw,null))
 val ack=TaxFiling("a","s","p","owner_reported_tax_reference_change",TaxPublicRevision(2,"••••A431"),TaxPublicRevision(3,"••••4321"),"approved","under_review",2,"2026-01-01T00:00:00Z",effects);assertTrue(ack.valid(p));assertFalse(ack.copy(effects=effects.copy(issuerVerified=true)).valid(p));assertFalse(ack.copy(previous=TaxPublicRevision(1,null)).valid(p))}
 @Test fun evidenceIsNotTaxAdvice(){val empty=TaxCatalog("b","buyer",null,null,false,false,null,null,emptyList(),0,null,effects);assertTrue(empty.valid("b","buyer",null));assertFalse(empty.copy(canAmend=true).valid("b","buyer",null));val row=TaxDoc("i","tin_certificate","pending","2026-01-01T00:00:00Z",null,true);assertTrue(row.valid());assertFalse(row.copy(type="nid_front").valid());assertFalse(empty.copy(effects=effects.copy(documentDownloadAvailable=true)).valid("b","buyer",null));assertTrue(taxHelpMessage("doc-id",true).description.contains("doc-id"));assertEquals("account",taxHelpMessage("doc-id",false).category)}
}
