# Manual outgoing settlement: evidence and accounting guard
This is an operator reconciliation workflow, not a transfer service, provider certification or legal clearance.

## Payouts
A buyer or supplier withdrawal request reserves wallet funds without debiting them. A finance administrator can now post an **already completed external transfer** only by recording its actual amount in BDT, time, transfer reference, a private statement/receipt record identifier and explicit attestation that the intended beneficiary and completed transfer were checked. The exact observed amount must match the request, and settlement must be between request creation and the present. A known destination and zero unallocated fee are required. Do not put account numbers, credentials, raw statements or public document URLs into the evidence identifier. The underlying document must be retained privately in the operator's authorized evidence system.

The evidence record, withdrawal debit, terminal decision, actor audit and recipient notice commit atomically. Both admin queues distinguish new operator-attested evidence from historical entries lacking it. A case-insensitive canonical reference is reserved once across outgoing rails and historical posted transfers are checked across methods; ambiguities must be reconciled rather than overriding uniqueness.

History pages do not determine wallet holds or supplier settlement totals; aggregate the entire relevant ledger. A rejected request releases the hold and does not debit funds. No gateway transfer is initiated by these endpoints.

## Fixture verification
Fresh disposable SQLite plus actual localhost Next HTTP, including synthetic KYC, separate supplier/buyer/admin identities and the full backend finance regression:
- Exact recorded simulated seller payout of ৳50 from a wallet of ৳80 left ৳30 and one evidence record.
- Reference-only, mismatched amount and future settlement time requests were refused with no debit.
- A replay was refused, including a differently cased reference on a buyer payout.
- The admin could read the stored operator evidence; a history of 101 synthetic failed records did not hide the ৳50 buyer hold or the supplier's historical ৳50 paid total.
- Existing complaint, multi-supplier payment and escrow, COD, wallet and signed local webhook regressions passed.

No production record, operator bank account or real transfer was accessed. These are synthetic statement identifiers and role-based accounting tests; actual provider/beneficiary acceptance and operational retention/sign-off are required separately.

## Migration
The additive `outboundTransferRecords` table leaves historical payout/refund rows intact; do not backfill guessed transfer timestamps, evidence or beneficiaries. Before deployment, audit legacy duplicates using normalized references across all three outgoing ledgers, investigate any ambiguous references privately, and verify that withdrawal balances/holds reconcile to provider statements. Existing entries without evidence remain historical, not operator-attested retroactively.

## Explicit funding for return refunds
For a completed transfer on an approved return, an operator must also identify the actual payer and the affected supplier allocation. The refund, evidence row, allocation ledger, approved remainder, escrow adjustment and buyer notice commit together. A marketplace-paid external refund can use only actual unreleased proceeds of the affected seller(s); deduct the precise allocation from their holds. An externally completed **direct supplier-to-buyer** transfer after payout release is recorded against that supplier's prior released amount without another platform wallet debit. One direct supplier transfer requires one supplier payer; distinct actual transfers require distinct references. Unrelated supplier funds must not be used. The application does not send the refund or invent platform-funded compensation.

A fresh actual Next HTTP disposable run verified an order paid ৳150, with a ৳50 hold for supplier A and ৳100 for supplier B. The approved ৳20 return concerned supplier A. Bare reference, wrong supplier and zero-value approval were refused. Two evidence-backed refund entries (৳8 and ৳12) consumed only A's held proceeds; the balance was held until the full remedy was recorded. Buyer acceptance then released ৳30 and ৳100 respectively, exactly matching net funded proceeds. No real money or provider was used. Return review decisions are compare-and-set with audit and notification in one transaction.

Historical refund entries without exact funding allocations are not classified by guesswork: the next operator refund for that order is blocked until historical funds are reconciled. For an order with missing/unfunded holds, released marketplace proceeds requiring a platform-funded refund, or a compensation policy that cannot be allocated from actual seller proceeds, finance needs a separately approved funding mechanism and externally verified records; these are not automatically posted. The new `refundFundingAllocations` model is additive, and legacy records remain intact.

The concurrent return fixture also verified a direct supplier-funded refund after a ৳50 seller release: three distinct externally attested transfers totaling ৳20 closed the approved return exactly, the supplier's marketplace wallet was not debited a second time, and duplicate/over-budget concurrent recordings were refused. Concurrent review produced one decision audit.
