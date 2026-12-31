# Original wallet debit on a reopened order

A buyer's GET `/api/orders/{id}` returns a nullable `walletDebitEvidence` on each payment. A non-null value is proof of a specific original wallet debit, **not** proof of bank settlement, current balance, delivery, or the net amount after subsequent refunds. Read the order status separately. Never prompt a second payment merely because historical evidence is absent.

The two ordinary wallet checkout writers atomically preserve the already-checked BDT denomination on both the payment's internal checkout record and the negative ledger posting. At read time the exact order, buyer wallet owner, positive payment amount, opposite-signed debit, BDT at posting, and stored transaction pointer must agree in one database snapshot. Ambiguous entries, unstamped legacy rows, unconfirmed payments, and foreign/supplier/admin views do not disclose a receipt. Changing today's wallet label does not rewrite a historical BDT posting. The response includes the posting time, amount/currency, order, payment and wallet transaction IDs; it never includes a wallet balance or the raw stored checkout object.

## Before rolling out

Update the existing relational database with the **nullable** `walletTransactions.orderDebitCurrency` column and `(relatedEntityId,type)` lookup index using the deployment's established migration and backup process. No backfill is appropriate. On a copy of an isolated prior-schema database, all 148 tables, 42 old rows and both original debit amounts remained unchanged and pre-existing postings had no currency stamp. This is not an operator migration or production sign-off.

The repository’s `checkout-wallet-denomination-smoke.mjs` exercises both real checkout writers and owner detail reads using disposable sessions and funds. `original-wallet-debit-web-fixture.ts` and `original-wallet-debit-web.py` exercise the reopened confirmation on a prior-schema copy and a stamped local fixture. Never run fixture writers against production.
