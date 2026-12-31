package com.zylod.wholesale.ui.wallet

import org.junit.Assert.*
import org.junit.Test

class OwnerWalletStatementTest{
 private val none=PostedMeasure("BDT",0.0,0,0,0.0)
 private val side=EscrowSide(none,none,0)
 private val open=OwnerWallet("b","buyer","w","w","recorded","recorded","BDT",130.02,130.02,10.0,65.01,55.01,120.02,"BDT",PostedSides("posted_wallet_records",none,none),SeparateEscrow(side,side,true),0.0,"BDT",emptyList())
 @Test fun ownerHoldsNeverAddedToWallet(){assertTrue(open.validFor("b","buyer"));assertFalse(open.validFor("someone","buyer"));assertFalse(open.validFor("b","supplier"));assertFalse(open.copy(availableBalance=130.02).validFor("b","buyer"));assertFalse(open.copy(reservedForWithdrawal=65.01).validFor("b","buyer"));assertFalse(open.copy(escrow=open.escrow.copy(separateFromWallet=false)).validFor("b","buyer"))}
 @Test fun missingIncompatibleAndOlderCurrency(){val absent=open.copy(id=null,walletId=null,walletState="not_opened",withdrawalState="not_opened",currency=null,recordedBalance=null,ledgerBalance=null,availableBalance=null,ledger=PostedSides("posted_wallet_records",null,null),totalRefunds=null);assertTrue(absent.validFor("b","buyer"));assertFalse(absent.copy(availableBalance=0.0).validFor("b","buyer"));assertTrue(open.copy(walletState="incompatible",withdrawalState="incompatible",availableBalance=null,currency="USD").validFor("b","buyer"));val row=PostedRow("r","deposit",3.0,3.0,null,"credit",null,"2026-05-01T00:00:00.000Z");assertTrue(row.valid());assertTrue(open.copy(recentTransactions=listOf(row)).validFor("b","buyer"));assertFalse(open.copy(recentTransactions=listOf(row,row)).validFor("b","buyer"))}
 @Test fun unknownRecordsCannotMasqueradeAsTotals(){assertTrue(PostedMeasure("BDT",7.01,1,2,null).valid());assertFalse(PostedMeasure("BDT",7.01,1,2,7.01).valid());assertFalse(PostedMeasure("BDT",7.01,1,0,null).valid());assertNull(walletMinor(0.001));assertEquals(1001L,walletMinor(10.01))}
}
