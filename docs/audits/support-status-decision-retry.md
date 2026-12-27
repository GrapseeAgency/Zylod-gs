# Exact support status decision recovery

## Actual prior behavior

Both current support status PATCH routes ignored an explicit retry key. Repeating the same ordinary resolution wrote another seller resolution timestamp and duplicate existing seller notice, while the buyer's unchanged state still rewrote activity time. After a genuine later reopening, retrying the earlier resolution overwrote both newer actual open states.

## Compatible correction

The existing buyer and seller ticket PATCH routes now accept an optional `Idempotency-Key` with an explicit existing permitted status (16–100 ASCII letters, digits, underscores or hyphens). Existing success status stays HTTP 200 and `data` is always the current actual persisted ticket. A keyed original decision adds `replayed: false` and an immutable `statusReceipt: { ticketId, fromStatus, status, changed, updatedAt, resolvedAt? }`; exact retry recovers it with `replayed: true` without replaying any state transition. Changed intent under the same key responds 409 with the earlier ticket ID.

A genuinely unchanged state with no assignment change is not another lifecycle decision; preserve its activity time and resolution timestamp. An explicit new key for an unchanged state can record a truthful no-op receipt (`changed: false`). Existing first responder assignment remains supported. A deliberate real later transition still works. Seller `resolvedAt` records the actual last resolution and is not erased by reopening or re-stamped by a same-state repeat. A genuinely new transition to resolved stamps its new actual resolution time.

Actual support decisions and explicit retry receipts are recorded in the same transaction. The existing seller-only status notice is recorded durably once per actual seller status change, then broadcast on the existing in-app rail. No new buyer status notice, status permission, external communication or workflow policy is added. No previous missing state history is inferred. The original current ticket field/response shape remains compatible.

## Executed evidence

Standalone `scripts/qa/support-status-retry-smoke.mjs` ran real previous/current supported buyer/admin and seller/admin routes on isolated loopback SQLite.

- Prior **2/2**: exact repeated resolution reset timestamp and duplicate seller notice; delayed same-key after actual reopen overwrote both newer states.
- Current **8/8** on two independent app processes: concurrent same-key original resolutions recover one actual decision each; exact repeated, unkeyed and keyed no-op do not restamp or emit new notices; genuine reopen retains last actual resolution evidence; delayed replay returns current open and immutable prior resolved receipt; changed key conflicts; deliberate actual re-resolution updates timestamp and seller-only notice once; actual history/audits and original order preserved without reply or commerce change.
- Regression: existing support conversation replies **8/8**, support filing **6/6**, scoped TypeScript, ESLint, syntax and diff checks passed.

No live support contact, external notice, funds or production order mutation was used. These are standalone local smoke results, not a combined-runner claim.
