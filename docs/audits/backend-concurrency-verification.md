# Backend concurrent transaction verification

Tested on the 095df180 source snapshot with the targeted checkout patch. All tests were local HTTP against the real Zylod handlers, a fresh disposable SQLite database, synthetic private KYC files reviewed through the actual administrator route, and synthetic references. No live payment provider, customer data, real funds or production traffic was used.

## Defect reproduced and corrected

The baseline suite passed 11 of 12 concurrent business cases. Two simultaneous Buy Now retries with the identical buyer-scoped key both returned 500 and produced no order. The application logged Prisma P2028: the default 5-second interactive transaction deadline expired during the database operations under local resource pressure. The mixed-entry last-item race and ordinary checkout retry already behaved correctly.

The targeted fix queues overlapping same-buyer/same-key checkout attempts within one process, rechecks the persisted receipt before attempting creation, and preserves the existing database unique key and request-fingerprint checks for cross-process correctness. It permits a bounded longer transaction budget and at most one retry for recognized acquisition/rollback errors (never arbitrary business or unique-key errors). An unresolved database busy state returns HTTP 503 with `Retry-After: 2` and instructions to retain the same checkout key. It does not insert payment or order rows outside the transaction and does not retry ambiguous unkeyed orders. Inventory, selected lines, wallet debits and charge snapshots remain atomic.

## Corrected run

All **13/13** passed, exit 0. This includes a real separate SQLite writer holding a RESERVED lock for 6.5 seconds while two identical Buy Now HTTP requests arrive. Both responses refer to the same saved order and stock was decremented exactly once (201 and 200, observed response time approximately 6.8 seconds). This verifies recovery from longer local contention, not unlimited horizontal-scale capacity.

| Concurrent case | Observed status pair | Persisted invariant |
|---|---|---|
| Two buyers, last variant, cart/direct entries | 201 / 409 | One order item; product and variant stock exactly zero |
| Two identical Buy Now retries | 201 / 200 | Same receipt, one decrement |
| Two identical Buy Now retries with 6.5s writer lock | 200 / 201 | Same receipt, one decrement |
| Two identical checkout retries | 200 / 201 | Same receipt, one decrement |
| Two duplicate transfer submissions | 201 / 409 | One payment reference row |
| Two duplicate transfer verifications | 422 / 200 | Exactly one verified receipt and one funded hold |
| Two buyer receipt confirmations | 200 / 200 | Exactly one wallet credit |
| Two duplicate return requests | 409 / 200 | One return request |
| Two duplicate refund references | 409 / 200 | Only one refund recorded |
| Two distinct refunds exceeding remaining budget | 422 / 200 | Approved remainder preserved and subsequently settled exactly |
| Two signed loopback provider-event replays | 200 / 200 | Single verified payment and escrow allocation |
| Two withdrawal requests greater than spendable amount | 201 / 400 | Single pending hold, wallet unchanged |
| Two duplicate payout decisions | 409 / 200 | Single completed payout and exact single debit |

Scoped TypeScript checking of checkout routes/helper passed. The corrected suite is `scripts/qa/backend-concurrency-regression.mjs`.

## Run against a disposable local fixture only

Generate Prisma for the current schema and start the local server using a new temporary SQLite database. The script creates all fixture accounts, categories, approved products and private KYC files. It intentionally refuses non-loopback endpoints, databases outside temporary roots, an invalid private-fixture path or a missing explicit fixture flag/secret.

```sh
export DATABASE_URL="file:/tmp/zylod-race-fixture/concurrency.db"
export KYC_PRIVATE_DIR="/tmp/zylod-race-fixture/private"
export QA_BASE=http://127.0.0.1:3196
export PAYMENT_WEBHOOK_SECRET=local-fixture-webhook-never-production
export ZYLOD_DISPOSABLE_FINANCE_TEST=1
# Create the directory, apply the schema and start the matching local server first.
node scripts/qa/backend-concurrency-regression.mjs
```

Use a new fixture database for every run. The combined production-like CI checks remain a separate gate. Multi-host deployment load, provider sandbox/production settlement and statutory/contractual finance policies remain operational prerequisites, not implied by this synthetic concurrency pass.
