# Backend finance corrections: verification and release prerequisites

This is a code/test milestone, not legal clearance or an assertion that production payment processing works. It adds no external provider credentials. Android was not edited.

## Verified local behaviors

The synthetic HTTP + Prisma/SQLite regression exercises multiple suppliers, checked tier prices, a two-installment transfer (৳100 + ৳140), duplicate receipt rejection, exact buyer-funded escrow, seller delivery distinct from buyer acceptance, dispute hold, two seller wallet credits (৳80 / ৳160), customer receipt confirmation idempotency, protected withdrawal holds, COD status progression and transfer reference uniqueness. It additionally checks actual wallet and earnings statement totals, a verified fixture top-up, cross-rail receipt replay refusal, signed local gateway installments with idempotent replay, and overpayment refusal. No real money moves; test administrators record synthetic fixture references only.

Before these tests, separate local checks reproduced and fixed fractional return, exact partial-refund remainder, duplicate refund reference, excessive return claim, charge-statement agreement, per-supplier document scope, and frozen order-time item identity.

## Migration guard (do not run against live data without the normal maintenance/backup process)

The Prisma schema now enforces one wallet per user and unique posted receipt references. Legacy data may have duplicates. Obtain the authorized production backup, restore it in an isolated environment, and run the following **read-only** duplicate-group counts first. A nonzero result requires a human-approved ledger reconciliation; do not delete or merge financial records mechanically.

```sql
SELECT COUNT(*) AS conflicts FROM (SELECT userId FROM wallets GROUP BY userId HAVING COUNT(*) > 1);
SELECT COUNT(*) AS conflicts FROM (SELECT transactionId FROM payments WHERE transactionId IS NOT NULL GROUP BY transactionId HAVING COUNT(*) > 1);
SELECT COUNT(*) AS conflicts FROM (SELECT provider, gatewayTrxId FROM walletTopups WHERE gatewayTrxId IS NOT NULL GROUP BY provider, gatewayTrxId HAVING COUNT(*) > 1);
SELECT COUNT(*) AS conflicts FROM (SELECT method, reference FROM refunds GROUP BY method, reference HAVING COUNT(*) > 1);
```

The disposable fixture produced 0, 0, 0, 0 before applying the schema. Also reconcile any existing cross-ledger overlap between credited top-ups and successful order receipts, reconcile wallet transactions against balances, and inspect legacy escrow releases and returns previously marked refunded with a remaining approved balance. No existing production data was changed or verified.

## Run the local financial regression

Use a disposable copy under `/tmp/`, make sure it has seeded fixture catalog/categories and generated Prisma client for current schema. Start the local Next server on 127.0.0.1:3193 with environment values below, using the isolated database only. Do **not** reuse a deployed server or production credentials.

```sh
export DATABASE_URL="file:$PWD/db/custom.db"
export PAYMENT_WEBHOOK_SECRET='local-fixture-webhook-never-production'
export ZYLOD_DISPOSABLE_FINANCE_TEST=1
# In the disposable workspace, with seed data and the server running locally:
node scripts/qa/backend-finance-regression.mjs
```

The fixture test writes new synthetic accounts and ledger data to that database. It exits on non-loopback/disposable prerequisites and assertion failures. Actual external-provider tests remain separate and must use authorized sandbox accounts.

## Business/operations inputs still required

- Statutory invoices/Mushak: validated legal issuing entity, tax basis and approved customer-specific document numbering. Order statements show the recorded charged amounts and no separately recorded tax amount; this is not a VAT-exemption declaration. Optional `ZYLOD_BILLING_NAME`, `ZYLOD_BILLING_ADDRESS`, `ZYLOD_BILLING_CITY`, `ZYLOD_BILLING_COUNTRY`, `ZYLOD_BILLING_PHONE`, `ZYLOD_BILLING_EMAIL` and `ZYLOD_BILLING_TIN` configure statement identity; do not use guessed values.
- Platform-funded discounts, commission and freight settlement: a real funding/fee ledger and approved allocation policy are required. Escrow cannot release an unfunded seller promise automatically. Actual released funds/withdrawals are reported separately from GMV; no commission rate is fabricated.
- Escrow: buyer acceptance is explicit, and open disputes/returns prevent release. Automatic timed acceptance is not enabled without an approved confirmation-period policy and monitored job. Any previously released funds requiring a later seller refund must be reconciled with the actual outbound transfer; no invented money movement.
- Verified-paid cancellations: direct cancellation refuses to claim a refund that has not actually happened. Finance must reconcile external payment/refund evidence through an appropriate authorized workflow. This does not initiate real payments or provider refunds.
- bKash, SSLCommerz, bank and courier acceptance: real provider credentials and authorized sandbox verification are required. The signed local webhook proves the application's reconciliation logic, not a third party's production contract.
