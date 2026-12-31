package com.zylod.wholesale.ui.account
import org.junit.Assert.*
import org.junit.Test
class PrivacyIntakeTest{
 private val ctx=RightsContext(null,listOf("held_escrow","open_shipment"))
 private val f=PrivacyFiling("r","buyer","deletion","t","2027-01-01T00:00:00.000Z",ctx,"owner_privacy_request",false,false,false)
 @Test fun distinctRequestFromActualErasure(){val cmd=RightsCommand("buyer","deletion",ctx,true);assertTrue(f.valid("buyer",cmd));assertFalse(f.copy(erasurePerformed=true).valid("buyer",cmd));assertFalse(f.copy(accountDeactivated=true).valid("buyer",cmd));assertFalse(f.valid("other",cmd));assertFalse(f.valid("buyer",cmd.copy(expected=RightsContext(null,emptyList()))))}
 @Test fun legacyContactIsNotAnOwnedTicket(){val old=f.copy(source="historical_contact_submission",legacy=true,review=null,ticketId=null,requestType="unspecified");assertTrue(old.valid("buyer"));assertFalse(old.copy(ticketId="t").valid("buyer"));assertFalse(RightsArchive("buyer","reviewed",listOf(old),null,false).valid("buyer","reviewed"));assertTrue(RightsArchive("buyer","legacy",listOf(old),null,false).valid("buyer","legacy"))}
 @Test fun unknownOrDuplicatedObligationIsNotAnAllClear(){assertFalse(RightsContext(null,listOf("open_return","open_return")).valid());assertFalse(RightsContext("","".split(" ")).valid());assertFalse(RightsContext(null,listOf("fully_cleared")).valid());assertTrue(ctx.valid())}
}
