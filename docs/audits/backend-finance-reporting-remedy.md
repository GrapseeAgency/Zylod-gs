# Finance reporting and accountable grievance remedy links
This is application verification against disposable synthetic data, not a bank/provider certification, tax opinion or production release.

The admin dashboard and analytics previously labeled booked order values, or gross successful payment amounts, as platform revenue. That cannot establish earnings. They now report actual verified gross order consideration, recorded external return and cancellation refunds, and net recorded order consideration separately. Platform revenue is explicitly not recorded: no approved fee/commission ledger was supplied. Dated charts use the actual verified payment timestamps, not order placement dates; undated legacy receipts are not assigned fictitious dates. Refund/payout/provider cash flows are not inferred from the order consideration totals. Historical payment rows marked refunded by old code are surfaced for reconciliation rather than silently represented as new attested transfers. Return and complaint counts now use their actual tables. The old constant dashboard health claim is removed; actual deployment probes are a separate operation.

A reviewed complaint can link eligible, already-completed operator-attested external return or cancellation refund records for the complaint's actual buyer, order and named shipment (if any). The server validates the transfer against the recorded refund, closed approved return, affected supplier allocation or actual cancellation scope, and refuses unrelated or fabricated references. Links, review status and actor audit commit together. A review-only decision without a linked transfer explicitly does not claim a financial remedy. Linking by itself does not send funds, create another refund, duplicate a payout, or verify real provider clearance. Existing decision notifications and buyer acceptance/dispute holds remain intact. Buyer and admin views retrieve the safe linked transfer summary; statement evidence identifiers and sibling/private documents are not exposed.

## Acceptance evidence
The expanded scripts/qa/backend-cancellation-returns-regression.mjs passed **82** role-based real API handler calls plus database/concurrency assertions on a fresh disposable SQLite database through a localhost adapter invoking the actual NextRequest handlers. It retains all prior cancellation, physical inspection, inventory revision, purchased-bundle and reconciliation checks, and adds:
- exact linked cancellation refund and two linked return refund transfers, with wrong-order and unknown transfer IDs refused;
- buyer-visible remedy links, no source evidence identifier exposed, unrelated supplier denied;
- the grievance held settlement while under review, then resolved against the actual recorded transfer evidence;
- synthetic verified gross receipts ৳40, recorded refunds ৳40, net order consideration ৳0, and platform revenue explicitly null; actual return and complaint counts.

Scoped TypeScript validation passed. The actual Next production combined release suite must also pass on the final main commit. No real funds, actual customer details, private statements, merchant accounts or provider credentials were accessed.

## Remaining external decisions
- Legal issuing entity, approved taxable bases/rates and statutory document numbering for genuine VAT/Mushak issuance. Recorded order statements are not tax invoices.
- Explicit platform-funded discount, commission/fee, freight/remittance and post-release marketplace-funded compensation policy, with a real authorized funding ledger. Unfunded/legacy ambiguous allocations fail closed.
- Actual bank/mobile/gateway/courier sandbox/provider reconciliation, substantiated beneficiary checks and privately retained statements; operator attestation is not independent provider confirmation.
- Approved confirmation/dispute-window policy and monitored automation if timed escrow release is offered. Current release remains explicit buyer acceptance, no guessed timeout.
- Real operator procedures for already released funds, multiple cancellation transfers, legacy unallocated refunds, unresolved external claims and physically unrecovered shipments. Unsupported exceptions are not silently posted.
