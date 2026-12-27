# Sample and inspection initial request retry recovery

## Observed prior behavior

These existing services allow deliberate new requests after an earlier terminal state. However, an explicit same-intent retry key was ignored. In the actual previous handlers a buyer's matching sample submission after a recorded cancellation created a second sample; a matching inspection submission after a recorded scheduling/failure decision created another pending request for the same original order and note. While active, the requests correctly failed duplicate creation, but the guard did not identify a particular initial filing.

## Compatible contract

Both existing initial POST routes (`/api/samples`, `/api/inspections`) accept an optional `Idempotency-Key`: 16–100 ASCII letters, digits, underscores or hyphens. New keyed filings have HTTP 201, their existing `data` shape, and top-level `replayed: false, filingReceipt: { id, status, createdAt }`. The receipt records the original initial state (`requested` for a sample or `pending` for an inspection).

An exact retry returns HTTP 200, the existing request's current actual status and original receipt with `replayed: true`, including after cancellation, delivery, completed report or failure. It does not create another row, audit, notification, reservation or service arrangement. Changed intent on the same key receives HTTP 409 with the actual earlier `sampleId` or `inspectionId`. A deliberately new request needs a new key; omitted keys continue their existing active-request rule and new-request eligibility after terminal states.

The original exact normalized quantity, product, optional variant and address reference are bound for samples; actual order, inspector type and optional request note are bound for inspections. Replay is independent of later address-book or catalog edits and reads the historically stored request evidence. Existing creation audits now record an explicit retry key, digest and acknowledgment in the same transaction. No prior history is inferred from matching unkeyed content. Existing value declaration, state machines, inspection report semantics and provider policy are unchanged.

## Executed evidence

`scripts/qa/service-request-retry-smoke.mjs` ran the actual previous and current ordinary route handlers on disposable loopback SQLite fixtures.

- Prior **2/2**: same explicit sample/inspection key after actual local terminal decisions created a second 201 request rather than recovering the first.
- Current **8/8** on two independent API processes: actual concurrent 201/200 and active exact replay, original sample variant and 25-piece bundle, quantity 1.25, original sample-only address snapshot after actual edit/delete, current canceled sample and failed inspection plus their immutable initial acknowledgments, preserved inspection type/order/note/finding, changed key intent 409, unchanged request/audit/notification/commerce records on retry, valid deliberate later new request and original unkeyed active-request conflict.
- Regression: existing sample lifecycle **10/10** and inspection lifecycle **12/12**, both two independent local processes. Scoped TypeScript, ESLint, script syntax and diff checks passed.

There was no physical sample dispatch, actual inspector booking, external report fetch, live marketplace data or real payment. This is standalone local smoke evidence, not a new combined-runner claim.
