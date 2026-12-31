package com.zylod.wholesale.ui.finance
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
class BankReferenceContractTest{
 private val row=BankRefRow("fixture-bank","Synthetic bank","•••• ০০১২","০০১২",null,null,null,false,false,"not_recorded",false,false,"2026-12-31T00:00:00Z")
 @Test fun masksAreIssuerEvidenceNotSuffixGuessesOrSettlement(){
    assertEquals(listOf(row),checkedBankRows(listOf(row)))
    assertEquals(emptyList<BankRefRow>(),checkedBankRows(emptyList()))
    assertNotNull(checkedBankRows(listOf(row.copy(accountNumber=null,last4=null))))
    for(x in listOf(row.copy(accountNumber="0000000012"),row.copy(verified=true),row.copy(usableForCheckout=true),
        row.copy(accountNumber="•••• 1234"),row.copy(settlementAuthorized=true)))assertNull(checkedBankRows(listOf(x)))
    assertNull(checkedBankRows(listOf(row,row)));assertNull(checkedBankRows(listOf(row.copy(isDefault=true),row.copy(id="other",isDefault=true))))
 }
 @Test fun cancelAndChangedReviewNeverPermitMutation()=runBlocking{
    var writes=0
    val result=changeBankReference(row,BankAction.Remove,{true},{listOf(row.copy(bankName="Different reference"))}){writes++}
    assertEquals(BankOutcome.Changed,result);assertEquals(0,writes)
    assertEquals(BankOutcome.Confirmed,changeBankReference(row,BankAction.Remove,{true},{emptyList()}){writes++})
    assertEquals(0,writes)
 }
 @Test fun preferenceReadbackCannotTurnAMissingOrDifferentRowIntoSuccess()=runBlocking{
    var reads=0;var writes=0
    assertEquals(BankOutcome.Unconfirmed,changeBankReference(row,BankAction.Prefer,{true},{
        if(reads++==0)listOf(row)else listOf(row.copy(id="other",isDefault=true))}){writes++})
    assertEquals(1,writes);assertEquals(2,reads)
 }
 @Test fun lostAcknowledgementReadOnceAndOwnerChangeStopsEverything()=runBlocking {
    var rows=listOf(row);var writes=0
    val result=changeBankReference(row,BankAction.Prefer,{true},{rows}){writes++;rows=listOf(row.copy(isDefault=true));error("lost ack")}
    assertEquals(BankOutcome.Confirmed,result);assertEquals(1,writes)
    assertEquals(BankOutcome.ScopeChanged,changeBankReference(row,BankAction.Remove,{false},{error("not read")}){error("not called")})
 }
}
