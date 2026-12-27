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
