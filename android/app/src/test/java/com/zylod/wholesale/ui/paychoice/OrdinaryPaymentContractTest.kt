package com.zylod.wholesale.ui.paychoice
import org.junit.Assert.*
import org.junit.Test
class OrdinaryPaymentContractTest{
 private val off=Enrollment(false,"approved_tokenized_setup_not_configured")
 private val offered=ChoiceData("buyer",ordinaryIds.toList(),MethodWallet("recorded","BDT",25.05),ReceivingRails(true,true,false),false,off)
 private val price=PaymentBasis("same-lines",25.05,true,"same-buyer-origin")
 @Test fun no_foreign_or_invented_wallet(){assertNotNull(checkedOptions("buyer",offered));assertNull(checkedOptions("another",offered))
  assertNull(checkedOptions("buyer",offered.copy(wallet=MethodWallet("recorded","USD",25.05))))
  assertNull(checkedOptions("buyer",offered.copy(wallet=MethodWallet("not_opened",null,0.0))))
  assertNull(checkedOptions("buyer",offered.copy(methods=ordinaryIds.toList()+"card")));assertFalse(amountOk(9.999))}
 @Test fun exact_eligible_balance_and_actual_methods(){assertTrue(eligible(Choice.Wallet,offered,price));assertFalse(eligible(Choice.Wallet,offered,price.copy(payable=25.06)))
  assertTrue(eligible(Choice.Bank,offered,price));assertTrue(eligible(Choice.Bkash,offered,price));assertFalse(eligible(Choice.Nagad,offered,price))
  assertFalse(eligible(Choice.Cod,offered,price));assertTrue(eligible(Choice.Cod,offered.copy(codEligible=true),price));assertFalse(eligible(Choice.Bank,offered,null))}
 @Test fun saved_reference_is_not_enrollment_and_must_be_masked(){val item=MaskedReference("record","credit","1234",false,"not_recorded");val page=ReferencePage("buyer",listOf(item),"next",off)
  assertEquals(page,checkedRefs("buyer",null,page));assertNull(checkedRefs("buyer","next",page));assertNull(checkedRefs("other",null,page))
  assertNull(checkedRefs("buyer",null,page.copy(items=listOf(item.copy(lastFour="12345")))));assertNull(checkedRefs("buyer",null,page.copy(items=listOf(item.copy(verification="approved")))))
  assertNull(checkedRefs("buyer",null,page.copy(setup=Enrollment(true,null))));assertNull(checkedRefs("buyer",null,page.copy(items=listOf(item,item))))}
}
