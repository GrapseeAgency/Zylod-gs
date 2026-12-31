package com.zylod.wholesale.ui.finance

import org.junit.Assert.*
import org.junit.Test

class BankFilingContractTest{
 private val v=BankReferenceInput(" Synthetic bank "," Buyer "," ০০০-০০১২ "," Synthetic branch ","",true)
 private val r=SavedBankFiling("f","Synthetic bank","•••• ০০১২","০০১২",true,"2026-01-01T00:00:00Z","2026-01-02T00:00:00Z",false,"not_recorded",false,false)
 @Test fun preservesRealIdentifiersIncludingBengaliDigitsAndLeadingZeroes(){
    val n=normalizedBankInput(v)!!;assertEquals("০০০-০০১২",n.accountNumber);assertEquals("০০১২",typedBankSuffix(n.accountNumber))
    assertNull(typedBankSuffix("1234"));assertNull(normalizedBankInput(v.copy(accountNumber="•••• 0012")))
    assertNull(normalizedBankInput(v.copy(branchName="two\nlines")))
    assertNull(normalizedBankInput(v.copy(bankName="b".repeat(161))))
 }
 @Test fun onlyOriginalMaskedEvidenceIsAcceptedIncludingEmptyHistoricalFields(){
    val n=normalizedBankInput(v)!!;val env=BankFilingEnvelope(true,true,r)
    assertEquals(r,env.checked(n));assertEquals(r,env.checked())
    assertNull(env.copy(data=r.copy(accountNumber="00000012")).checked())
    assertNull(env.copy(data=r.copy(last4="9999")).checked())
    assertNull(env.copy(data=r.copy(settlementAuthorized=true)).checked())
    assertNull(env.copy(data=r.copy(filedAt="yesterday")).checked())
    assertNull(env.copy(created=null).checked());assertNull(env.checked(n.copy(accountNumber="22229999")))
 }
 @Test fun identicalExistingRecordIsNotRepreferredByAnOldFiling(){
    val n=normalizedBankInput(v)!!; val earlier=r.copy(preferredAtFiling=false)
    assertEquals(earlier,BankFilingEnvelope(true,false,earlier).checked(n))
    assertNull(BankFilingEnvelope(true,true,earlier).checked(n))
 }
}
