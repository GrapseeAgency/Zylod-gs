# Durable supplier quote outcomes

A buyer deciding a pending quote records the result and the affected supplier's in-app notification **in one transaction**. An explicit rejection notifies only that supplier. A whole-request award notifies the winner and every supplier whose still-pending quote was actually marked rejected by that decision. Previously rejected quotes do not get a second notice. A stale/replayed/racing decision cannot create duplicate inbox records; existing API status and exact-revision semantics remain unchanged.

The normal signed-in account notification list and detail return the additive nullable field:
```
rfqOutcome: {rfqId, quoteId, revision, status, reason} | null
```
Status is the supplier's quote status (`accepted` or `rejected`). Reason distinguishes `accepted`, explicitly `declined`, and `not_selected` at a whole-request award. Related ID remains the RFQ ID. The body names the recipient's own revision, not another supplier, price, shipping term or order number. A recorded award is not a sale or payment. Pre-existing and unrelated notification kinds have null outcome metadata. No SMS, email, mobile push, or new external transport is sent.

The existing seller live hint is best effort and specific to each affected seller; the account record still works if nobody was online. The shared RFQ activity remains a refresh signal only. Stock, exact quote conversion, payment and fulfillment paths are not changed.

`node scripts/qa/rfq-outcome-smoke.mjs` is a **standalone disposable-loopback** check requiring a fresh temporary SQLite marketplace and matching Prisma client. It covers actual multi-supplier award and explicit rejection, concurrent/stale retries, reopening each supplier's own inbox, and absence of duplicate order/stock/payment effects. It is not registered in the general launch runner.
