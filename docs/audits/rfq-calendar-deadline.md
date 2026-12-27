# Actual calendar validity on new legacy RFQ deadlines

The existing ordinary `POST /api/rfq` linked and inquiry request paths used
JavaScript Date after only checking that the result was finite. Actual
February 30 date-only and offset-instant requests on a fresh local fixture
both succeeded and persisted a normalized March deadline different from the
explicitly requested calendar day. Existing catalog/sourcing basket schemas
already rejected those invalid ISO instants (400) and are unchanged.
Baseline3 reproduced the defect and established valid deadline/quote behavior.

The legacy path now validates the actual Gregorian YYYY-MM-DD portion of an
explicit date-only or ISO instant **before** Date parsing. Impossible month/day
combinations are rejected with the existing valid-quoting-deadline 400 rather
than normalized. The established valid date-only UTC midnight and offset
instant interpretations remain exactly as before, as do other existing
legacy Date formats. Basket validation continues using the same schema.
The pure calendar check is shared with the already verified reschedule
calendar validation; its future-day rules are unchanged.

No new "future only" requirement, timezone interpretation, end-of-day cutoff,
award expiry or order-conversion policy is added. The deadline still closes
new/revised supplier submissions under existing rules, not an existing exact
offer's award. An earlier actual stored normalized deadline remains as
recorded; no historical requests, dates, prices or quotes are rewritten.

`scripts/qa/rfq-calendar-deadline-smoke.mjs` on actual local loopback handlers
and a fresh marked disposable SQLite database: current3/3 (all invalid
explicit ISO/date-only inputs rejected before records; exact valid leap-day
and offset instant across the supported modes; unchanged elapsed/unspecified
deadline quote behavior, no orders/payments). Authentic previous-handler
history1 also passed: existing normalized prior timestamp and status read
unchanged, no inferred original date. Prior actual RFQ quantity precision9,
opportunity/elapsed submission and existing later award9, reschedule7 and
scoped TypeScript/ESLint passed. Standalone ordinary QA, not general launch
runner integration.
